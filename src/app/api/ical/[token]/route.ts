import { renderIcal } from "@/domain/ical";
import { getConfigResult } from "@/server/config";
import { sha256Hex } from "@/server/crypto/secretbox";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";

export const dynamic = "force-dynamic";

/**
 * Kalender-Abo (iCal, nur lesen). Die geheime Adresse ist der Zugang: Wer sie kennt, sieht die Buchungen des
 * Betriebs bzw. der Ressource (ohne Testbuchungen). Gespeichert ist nur der Hash des Tokens; widerrufbar in den
 * Einstellungen. Unbekannte, widerrufene und fehlerhafte Tokens sehen von außen gleich aus (404).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const cfg = getConfigResult();
  const raw = (await params).token.replace(/\.ics$/i, "");
  const notFound = () => new Response("Nicht gefunden", { status: 404, headers: { "cache-control": "no-store" } });
  if (!cfg.ok || !/^[A-Za-z0-9_-]{32,64}$/.test(raw)) return notFound();
  const hash = sha256Hex(raw);
  if (!(await rateLimit(`ical:${hash}`, 60, 60_000)).ok) return new Response("Zu viele Abrufe", { status: 429, headers: { "retry-after": "60" } });

  const db = createServiceClient();
  const { data: feed } = await db.from("calendar_feeds").select("id, business_id, resource_id, businesses(name), resources(name)").eq("token_hash", hash).is("revoked_at", null).maybeSingle();
  if (!feed) return notFound();

  const now = new Date();
  let query = db
    .from("bookings")
    .select("id, starts_at, ends_at, party_size, contacts(display_name), services(name), resources(name)")
    .eq("business_id", feed.business_id)
    .eq("status", "confirmed")
    .eq("is_test", false)
    .gt("ends_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
    .lt("starts_at", new Date(now.getTime() + 365 * 86_400_000).toISOString())
    .order("starts_at")
    .limit(2000);
  if (feed.resource_id) query = query.eq("resource_id", feed.resource_id);
  const { data: bookings, error } = await query;
  if (error) return new Response("Vorübergehend nicht verfügbar", { status: 503, headers: { "retry-after": "120" } });
  await db.from("calendar_feeds").update({ last_used_at: now.toISOString() }).eq("id", feed.id);

  const body = renderIcal({
    name: feed.resources?.name ? `${feed.businesses?.name ?? "Tresen AI"} – ${feed.resources.name}` : (feed.businesses?.name ?? "Tresen AI"),
    now,
    events: (bookings ?? []).map((b) => ({
      uid: `${b.id}@tresen.ai`,
      start: new Date(b.starts_at),
      end: new Date(b.ends_at),
      summary: `${b.services?.name ?? "Buchung"} – ${b.contacts?.display_name ?? "Kund·in"}`,
      description: `${b.resources?.name ?? ""}${b.party_size > 1 ? ` · ${b.party_size} Personen` : ""}`.trim() || undefined,
    })),
  });
  return new Response(body, { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=300", "content-disposition": 'inline; filename="tresen.ics"' } });
}
