import { scoped, type BusinessScope } from "@/server/business-scope";
import { formatWhenIn, isLanguage, type Language } from "@/domain/language";
import "server-only";
import { bookingLabel } from "@/domain/booking-label";
import { customerTexts, voiceFromBusiness } from "@/domain/voice";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";

/** Name der Hinweis-Vorlage für Erinnerungen außerhalb des 24-Stunden-Fensters: {{1}} = Vorname, {{2}} = Leistung und Zeitpunkt. */
export const REMINDER_TEMPLATE_NAME = "termin_erinnerung";

export function renderTemplate(body: string, params: string[]): string {
  return body.replace(/\{\{(\d)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? "");
}

/** Freigegebene Hinweis-Vorlage eines Betriebs (nie Werbung, nie Entwürfe). */
export async function approvedUtilityTemplate(db: Db, businessId: string, name: string) {
  const { data } = await db
    .from("message_templates")
    .select("name, language, category, body")
    .eq("business_id", businessId)
    .eq("category", "utility")
    .eq("status", "approved")
    .eq("name", name)
    .limit(1)
    .maybeSingle();
  return data;
}

/**
 * Sendet fällige Terminerinnerungen aller Betriebe. Ob gesendet werden darf (Abmeldung, Nachrichtenfenster,
 * höchstens eine je Buchung), entscheidet die Datenbankfunktion atomar – hier wird nur vorbereitet.
 * Wer erst innerhalb der Erinnerungszeit gebucht hat, bekommt keine Erinnerung (die Bestätigung ist frisch).
 */
export async function sendBookingReminders(db: Db, config: AppConfig, now: Date, scope?: BusinessScope | null): Promise<Record<string, number>> {
  const total = { businesses: 0, sent: 0, template: 0, skipped: 0, window_closed: 0 };
  const { data: businesses, error } = await scoped(
    db.from("businesses").select("id, name, assistant_name, address_form, booking_reminder_hours").not("booking_reminder_hours", "is", null),
    scope,
    "id",
  ).limit(2000);
  if (error) throw new Error("Betriebe konnten nicht gelesen werden");

  for (const b of businesses ?? []) {
    const hours = b.booking_reminder_hours ?? 0;
    if (hours <= 0) continue;
    const until = new Date(now.getTime() + hours * 3_600_000).toISOString();
    const { data: due } = await db
      .from("bookings")
      .select("id, kind, starts_at, ends_at, created_at, resources(name, kind), services(name), contacts(display_name), conversations(language)")
      .eq("business_id", b.id)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .is("reminder_status", null)
      .not("conversation_id", "is", null)
      .gt("starts_at", now.toISOString())
      .lte("starts_at", until)
      .order("starts_at")
      .limit(200);
    if (!due?.length) continue;
    total.businesses++;

    const template = await approvedUtilityTemplate(db, b.id, REMINDER_TEMPLATE_NAME);

    for (const booking of due) {
      const startsAt = new Date(booking.starts_at).getTime();
      if (new Date(booking.created_at).getTime() > startsAt - hours * 3_600_000) {
        await db
          .from("bookings")
          .update({ reminder_status: "skipped", reminder_at: now.toISOString(), reminder_note: "kurzfristig gebucht" })
          .eq("id", booking.id)
          .eq("business_id", b.id)
          .is("reminder_status", null);
        total.skipped++;
        continue;
      }
      const resource = booking.resources?.name ?? "";
      // Sprache des Gesprächs: Text und Datum darin; Vorlagen außerhalb des Fensters bleiben in ihrer freigegebenen Sprache
      const lang: Language = isLanguage(booking.conversations?.language) ? booking.conversations.language : "de";
      const when = lang === "de" || booking.kind === "stay" ? bookingLabel(booking, booking.resources?.kind ?? "") : formatWhenIn(new Date(booking.starts_at), lang);
      const what = `${booking.services?.name ?? "Termin"}, ${when}${resource ? ` (${resource})` : ""}`;
      const params = [(booking.contacts?.display_name ?? "").trim().split(/\s+/)[0] || "Hallo", what];
      const { data: outcome, error: rpcError } = await db.rpc("send_booking_reminder", {
        p_business_id: b.id,
        p_booking_id: booking.id,
        p_now: now.toISOString(),
        p_body: customerTexts(voiceFromBusiness(b), lang).bookingReminder(what),
        ...(template
          ? {
              p_template_body: renderTemplate(template.body, params),
              p_template_meta: { name: template.name, language: template.language, category: template.category, params },
              p_template_cost_eur: config.costs.whatsapp?.utilityEur ?? 0,
            }
          : {}),
      });
      if (rpcError) throw new Error("Erinnerung konnte nicht verarbeitet werden");
      if (outcome === "sent") total.sent++;
      else if (outcome === "sent_template") total.template++;
      else if (outcome === "window_closed") total.window_closed++;
      else total.skipped++;
    }
  }
  return total;
}
