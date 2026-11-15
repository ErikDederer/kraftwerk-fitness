import { scoped, type BusinessScope } from "@/server/business-scope";
import "server-only";
import type { AppConfig } from "@/server/config";
import { ConnectorError } from "@/server/connectors/http";
import { getConnection, markConnectionError, markConnectionSynced, readConnectionSecret, updateConnectionSecret } from "@/server/connectors/store";
import type { Db } from "@/server/supabase/clients";
import { createGoogleCalendar } from "./google";
import { createMicrosoftCalendar } from "./microsoft";
import type { BusyInterval, CalendarProvider, CalendarProviderKey, CalendarTokens } from "./types";

export const CALENDAR_PROVIDERS: CalendarProviderKey[] = ["google_calendar", "microsoft_calendar"];
export const isCalendarProvider = (v: string): v is CalendarProviderKey => (CALENDAR_PROVIDERS as string[]).includes(v);

type Net = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

/** Anbieter-Client, sofern der OAuth-Client der Plattform konfiguriert ist. */
export function calendarProvider(config: AppConfig, key: CalendarProviderKey, net: Net = {}): CalendarProvider | null {
  if (key === "google_calendar") return config.calendar?.google ? createGoogleCalendar(config.calendar.google, net) : null;
  return config.calendar?.microsoft ? createMicrosoftCalendar(config.calendar.microsoft, net) : null;
}

export type CalendarAccess = { provider: CalendarProvider; key: CalendarProviderKey; accessToken: string; resourceId: string | null };

/**
 * Aktive Kalender-Verbindung eines Betriebs mit gültigem Access-Token. Läuft das Token ab, wird es erneuert
 * und (samt ggf. neuem Refresh-Token) verschlüsselt zurückgeschrieben. Schlägt das fehl, wird die Verbindung
 * als Fehler markiert – mit einem Satz, was zu tun ist.
 */
export async function getCalendarAccess(db: Db, config: AppConfig, businessId: string, net: Net = {}, now = new Date()): Promise<CalendarAccess | null> {
  for (const key of CALENDAR_PROVIDERS) {
    const provider = calendarProvider(config, key, net);
    if (!provider) continue;
    const connection = await getConnection(db, businessId, key);
    if (!connection || connection.status === "disconnected") continue;
    const tokens = await readConnectionSecret<CalendarTokens>(db, config, businessId, key);
    if (!tokens?.accessToken) continue;
    const resourceId = typeof connection.config.resource_id === "string" ? connection.config.resource_id : null;
    if (new Date(tokens.expiresAt).getTime() > now.getTime()) return { provider, key, accessToken: tokens.accessToken, resourceId };
    try {
      const fresh = await provider.refresh(tokens);
      await updateConnectionSecret(db, config, businessId, key, fresh);
      return { provider, key, accessToken: fresh.accessToken, resourceId };
    } catch (e) {
      await markConnectionError(db, businessId, key, e);
      return null;
    }
  }
  return null;
}

/**
 * Belegte Zeiten aus dem verbundenen Kalender. Bei einem Fehler des Anbieters wird die Verbindung als Fehler
 * markiert und eine leere Liste geliefert: Die Assistentin bleibt erreichbar und bucht nach dem Tresen-Kalender –
 * die Karte „Verbindungen“ zeigt, dass der Abgleich gestört ist. (Bewusst kein Stillstand der Buchung.)
 */
export async function externalBusy(db: Db, config: AppConfig, businessId: string, from: Date, to: Date, net: Net = {}): Promise<{ busy: BusyInterval[]; resourceId: string | null } | null> {
  const access = await getCalendarAccess(db, config, businessId, net);
  if (!access) return null;
  try {
    const busy = await access.provider.listBusy(access.accessToken, from, to);
    return { busy, resourceId: access.resourceId };
  } catch (e) {
    await markConnectionError(db, businessId, access.key, e);
    return { busy: [], resourceId: access.resourceId };
  }
}

const BATCH = 20;

/**
 * Abgleich Tresen → Kalender für einen Betrieb: neue bestätigte Buchungen eintragen, abgesagte entfernen.
 * Testbuchungen werden nie übertragen. Idempotent: Die Buchungs-ID dient beim Anbieter als Schlüssel.
 */
export async function syncBusinessCalendar(db: Db, config: AppConfig, businessId: string, net: Net = {}, now = new Date()): Promise<{ pushed: number; removed: number; failed: number }> {
  const result = { pushed: 0, removed: 0, failed: 0 };
  const access = await getCalendarAccess(db, config, businessId, net, now);
  if (!access) return result;
  const connection = await getConnection(db, businessId, access.key);
  const since = connection?.connectedAt ?? now.toISOString();

  let push = db
    .from("bookings")
    .select("id, starts_at, ends_at, party_size, kind, resource_id, contacts(display_name), services(name), resources(name)")
    .eq("business_id", businessId)
    .eq("status", "confirmed")
    .eq("is_test", false)
    .is("external_event_id", null)
    .gt("ends_at", now.toISOString())
    // nur Buchungen seit dem Verbinden – der Kalender wird nicht rückwirkend gefüllt
    .gte("created_at", since)
    .order("starts_at")
    .limit(BATCH);
  if (access.resourceId) push = push.eq("resource_id", access.resourceId);
  const { data: toPush } = await push;
  const { data: toRemove } = await db
    .from("bookings")
    .select("id, external_event_id")
    .eq("business_id", businessId)
    .eq("status", "cancelled")
    .eq("external_provider", access.key)
    .not("external_event_id", "is", null)
    .limit(BATCH);

  let lastError: unknown;
  for (const b of toPush ?? []) {
    try {
      const people = b.party_size > 1 ? ` · ${b.party_size} Personen` : "";
      const eventId = await access.provider.createEvent(access.accessToken, {
        bookingId: b.id,
        summary: `${b.services?.name ?? "Buchung"} – ${b.contacts?.display_name ?? "Kund·in"}`,
        description: `Gebucht über Tresen AI · ${b.resources?.name ?? ""}${people}`,
        start: new Date(b.starts_at),
        end: new Date(b.ends_at),
      });
      await db.from("bookings").update({ external_event_id: eventId, external_provider: access.key }).eq("id", b.id).eq("business_id", businessId);
      result.pushed++;
    } catch (e) {
      result.failed++;
      lastError = e;
      // Anmeldung ungültig oder Anbieter drosselt: nicht jede weitere Buchung einzeln scheitern lassen
      if (e instanceof ConnectorError && (e.kind === "auth" || e.kind === "rate_limit")) break;
    }
  }
  if (!(lastError instanceof ConnectorError && lastError.kind === "auth")) {
    for (const b of toRemove ?? []) {
      try {
        await access.provider.deleteEvent(access.accessToken, b.external_event_id!);
        await db.from("bookings").update({ external_event_id: null, external_provider: null }).eq("id", b.id).eq("business_id", businessId);
        result.removed++;
      } catch (e) {
        result.failed++;
        lastError = e;
        if (e instanceof ConnectorError && (e.kind === "auth" || e.kind === "rate_limit")) break;
      }
    }
  }
  if (lastError) await markConnectionError(db, businessId, access.key, lastError);
  else await markConnectionSynced(db, businessId, access.key, now);
  return result;
}

/** Alle Betriebe mit aktiver Kalender-Verbindung abgleichen (Scheduler). */
export async function syncAllCalendars(db: Db, config: AppConfig, now: Date, net: Net = {}, scope?: BusinessScope | null) {
  const totals = { businesses: 0, pushed: 0, removed: 0, failed: 0 };
  if (!config.calendar?.google && !config.calendar?.microsoft) return totals;
  const { data } = await scoped(db.from("connections").select("business_id").in("provider", CALENDAR_PROVIDERS).neq("status", "disconnected"), scope).limit(500);
  for (const businessId of new Set((data ?? []).map((c) => c.business_id))) {
    const r = await syncBusinessCalendar(db, config, businessId, net, now);
    totals.businesses++;
    totals.pushed += r.pushed;
    totals.removed += r.removed;
    totals.failed += r.failed;
  }
  return totals;
}
