import { scoped, type BusinessScope } from "@/server/business-scope";
import { isLanguage } from "@/domain/language";
import "server-only";
import { customerTexts, voiceFromBusiness } from "@/domain/voice";
import type { AppConfig } from "@/server/config";
import { approvedUtilityTemplate, renderTemplate } from "@/server/reminders";
import type { Db } from "@/server/supabase/clients";

/** Hinweis-Vorlage für Bewertungsbitten außerhalb des 24-Stunden-Fensters: {{1}} = Vorname, {{2}} = Link. */
export const REVIEW_TEMPLATE_NAME = "bewertung_bitte";
const HOUR = 3_600_000;

/**
 * Bittet nach dem Termin um eine Bewertung (zwischen 2 und 48 Stunden danach). Einwilligung, Abmeldung,
 * Nachrichtenfenster und „höchstens eine“ prüft die Datenbankfunktion atomar.
 */
export async function sendReviewRequests(db: Db, config: AppConfig, now: Date, scope?: BusinessScope | null): Promise<Record<string, number>> {
  const total = { businesses: 0, sent: 0, template: 0, skipped: 0 };
  const { data: businesses, error } = await scoped(
    db.from("businesses").select("id, name, assistant_name, address_form, review_url").eq("review_request_enabled", true).not("review_url", "is", null),
    scope,
    "id",
  ).limit(2000);
  if (error) throw new Error("Betriebe konnten nicht gelesen werden");

  for (const b of businesses ?? []) {
    const { data: due } = await db
      .from("bookings")
      .select("id, contacts(display_name), conversations(language)")
      .eq("business_id", b.id)
      .eq("status", "confirmed")
      .eq("is_test", false)
      .is("review_status", null)
      .not("conversation_id", "is", null)
      .lte("ends_at", new Date(now.getTime() - 2 * HOUR).toISOString())
      .gte("ends_at", new Date(now.getTime() - 48 * HOUR).toISOString())
      .order("ends_at")
      .limit(200);
    if (!due?.length || !b.review_url) continue;
    total.businesses++;
    const template = await approvedUtilityTemplate(db, b.id, REVIEW_TEMPLATE_NAME);
    for (const booking of due) {
      const params = [(booking.contacts?.display_name ?? "").trim().split(/\s+/)[0] || "Hallo", b.review_url];
      const { data: outcome, error: rpcError } = await db.rpc("send_review_request", {
        p_business_id: b.id,
        p_booking_id: booking.id,
        p_now: now.toISOString(),
        p_body: customerTexts(voiceFromBusiness(b), isLanguage(booking.conversations?.language) ? booking.conversations.language : "de").reviewRequest(b.review_url),
        ...(template
          ? {
              p_template_body: renderTemplate(template.body, params),
              p_template_meta: { name: template.name, language: template.language, category: template.category, params },
              p_template_cost_eur: config.costs.whatsapp?.utilityEur ?? 0,
            }
          : {}),
      });
      if (rpcError) throw new Error("Bewertungsbitte konnte nicht verarbeitet werden");
      if (outcome === "sent") total.sent++;
      else if (outcome === "sent_template") total.template++;
      else total.skipped++;
    }
  }
  return total;
}
