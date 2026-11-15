import { scoped, type BusinessScope } from "@/server/business-scope";
import "server-only";
import { firstName, hasFeature, quarterOf, renderTemplate } from "@/domain/pricing";
import { WAITLIST_QUIET } from "@/domain/waitlist";
import { berlinHm } from "@/lib/time";
import { getBusinessBilling } from "@/server/billing/budget";
import { getCampaignSender, type CampaignSender } from "@/server/campaigns/sender";
import type { AppConfig } from "@/server/config";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";

/** Freigegebene Werbe-Vorlage für den Erstkontakt zu Leads aus Anzeigen: {{1}} = Vorname. */
export const LEAD_TEMPLATE_NAME = "lead_begruessung";
const GIVE_UP_MS = 7 * 24 * 3_600_000;

/**
 * Leads aus Lead-Anzeigen, die nicht selbst geschrieben haben, einmal anschreiben.
 * Reihenfolge der Wahl: Der Lead schreibt selbst (dann passiert hier nichts) → sonst nach der eingestellten
 * Wartezeit eine freigegebene Vorlage – nur mit Einwilligung aus dem Formular, im Budget, höchstens eine
 * Werbe-Nachricht je Person und Quartal, tagsüber. Die Prüfungen laufen atomar in der Datenbank.
 */
export async function contactPendingLeads(
  db: Db,
  config: AppConfig,
  now: Date,
  opts: { sender?: CampaignSender | null; quietHours?: { from: string; to: string } | null; scope?: BusinessScope | null } = {},
): Promise<Record<string, number>> {
  const total = { sent: 0, self: 0, skipped: 0, failed: 0, waiting: 0 };
  const quiet = opts.quietHours === undefined ? WAITLIST_QUIET : opts.quietHours;
  const hm = berlinHm(now);
  if (quiet && (hm < quiet.from || hm >= quiet.to)) return { ...total, quiet_hours: 1 };

  const { data: events, error } = await scoped(
    db
      .from("meta_lead_events")
      .select("id, business_id, created_at, businesses(lead_contact_after_minutes)")
      .is("first_contact_status", null)
      .eq("consent", true)
      .not("contact_id", "is", null),
    opts.scope,
  )
    .order("created_at")
    .limit(200);
  if (error) throw new Error("Leads konnten nicht gelesen werden");

  const quarter = quarterOf(now);
  const perBusiness = new Map<string, { sender: CampaignSender | null; template: { name: string; language: string; category: string; body: string } | null; allowed: boolean }>();
  for (const e of events ?? []) {
    const wait = e.businesses?.lead_contact_after_minutes;
    const age = now.getTime() - new Date(e.created_at).getTime();
    if (wait === null || wait === undefined) continue; // Betrieb schreibt Leads nicht von sich aus an
    if (age < wait * 60_000) {
      total.waiting++;
      continue;
    }
    let ctx = perBusiness.get(e.business_id);
    if (!ctx) {
      const billing = await getBusinessBilling(db, e.business_id, now);
      const { data: template } = await db
        .from("message_templates")
        .select("name, language, category, body")
        .eq("business_id", e.business_id)
        .eq("name", LEAD_TEMPLATE_NAME)
        .eq("category", "marketing")
        .eq("status", "approved")
        .limit(1)
        .maybeSingle();
      ctx = {
        allowed: hasFeature(billing.plan, "campaigns") && billing.budget.marketingAllowed,
        template,
        sender: opts.sender === undefined ? await getCampaignSender(db, config, e.business_id) : opts.sender,
      };
      perBusiness.set(e.business_id, ctx);
    }
    // Noch nicht möglich (keine Vorlage, kein Kanal, Budget): warten – nach einer Woche ist der Anlass vorbei
    if (!ctx.allowed || !ctx.template || !ctx.sender) {
      if (age > GIVE_UP_MS) {
        await db.from("meta_lead_events").update({ first_contact_status: "skipped", first_contact_at: now.toISOString(), first_contact_note: "nicht möglich (Vorlage, Kanal oder Budget)" }).eq("id", e.id).is("first_contact_status", null);
        total.skipped++;
      } else total.waiting++;
      continue;
    }

    const { data, error: claimError } = await db.rpc("claim_lead_first_contact", { p_business_id: e.business_id, p_event_id: e.id, p_now: now.toISOString(), p_quarter: quarter });
    if (claimError) throw new Error("Erstkontakt konnte nicht reserviert werden");
    const row = data?.[0];
    if (!row || row.outcome === "already") continue;
    if (row.outcome === "self") {
      total.self++;
      continue;
    }
    if (row.outcome !== "claimed" || !row.contact_id || !row.phone) {
      total.skipped++;
      continue;
    }
    const params = [firstName(row.display_name ?? "") || "du"];
    try {
      await ctx.sender.send({
        businessId: e.business_id,
        contactId: row.contact_id,
        displayName: row.display_name ?? "",
        phone: row.phone,
        chatwootContactId: row.chatwoot_contact_id ? Number(row.chatwoot_contact_id) : null,
        template: ctx.template,
        params,
        rendered: renderTemplate(ctx.template.body, params),
      });
      await db.rpc("complete_lead_first_contact", { p_business_id: e.business_id, p_event_id: e.id, p_ok: true, p_quarter: quarter, p_error: "" });
      await db.from("usage_events").insert({ business_id: e.business_id, kind: "whatsapp_template", cost_eur: config.costs.whatsappTemplateEur ?? 0 });
      total.sent++;
    } catch (err) {
      await db.rpc("complete_lead_first_contact", { p_business_id: e.business_id, p_event_id: e.id, p_ok: false, p_quarter: quarter, p_error: err instanceof Error ? err.message.slice(0, 120) : "Fehler" });
      log.warn("meta.lead_first_contact_failed", { error: err instanceof Error ? err : new Error("unbekannt") });
      total.failed++;
    }
  }
  return total;
}
