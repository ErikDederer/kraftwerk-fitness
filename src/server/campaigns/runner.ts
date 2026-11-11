import "server-only";
import { firstName, hasFeature, quarterOf, renderTemplate } from "@/domain/pricing";
import { berlinToUtc, berlinYmd } from "@/lib/time";
import { getBusinessBilling, recordBudgetAlerts } from "@/server/billing/budget";
import type { AppConfig } from "@/server/config";
import { budgetAlertNotifier } from "@/server/email/notify";
import type { Db } from "@/server/supabase/clients";
import { getCampaignSender, type CampaignSender } from "./sender";

export type BatchResult = { sent: number; failed: number; skipped: number; status: string };

/**
 * Sendet EIN kleines Paket einer laufenden Kampagne (Scheduler: höchstens ein Paket pro Takt).
 * Regeln: Tarif mit Kampagnen · Budget erlaubt Marketing (oder „nach Verbrauch“) · nur freigegebene Vorlage ·
 * je Person: Einwilligung, keine Abmeldung, max. 1 Marketing-Nachricht pro Quartal (atomar in der DB).
 */
export async function runCampaignBatch(
  db: Db,
  config: AppConfig,
  businessId: string,
  campaignId: string,
  now: Date,
  senderOverride?: CampaignSender | null,
): Promise<BatchResult> {
  const result: BatchResult = { sent: 0, failed: 0, skipped: 0, status: "running" };
  const { data: c } = await db
    .from("campaigns")
    .select("id, status, batch_size, daily_limit, message_templates(name, language, category, body, status)")
    .eq("business_id", businessId)
    .eq("id", campaignId)
    .single();
  if (!c || c.status !== "running") return { ...result, status: c?.status ?? "missing" };
  const template = c.message_templates;
  const setStatus = async (status: string) => {
    await db.from("campaigns").update({ status, ...(status === "completed" ? { completed_at: now.toISOString() } : {}) }).eq("id", c.id).eq("business_id", businessId);
    result.status = status;
  };

  const billing = await getBusinessBilling(db, businessId, now);
  await recordBudgetAlerts(db, businessId, billing, budgetAlertNotifier(db, config, businessId, billing));
  if (!hasFeature(billing.plan, "campaigns")) {
    await setStatus("paused");
    return result;
  }
  if (!billing.budget.marketingAllowed) {
    await setStatus("paused_budget");
    return result;
  }
  if (!template || template.status !== "approved") {
    await setStatus("paused");
    return result;
  }
  const sender = senderOverride === undefined ? await getCampaignSender(db, config, businessId) : senderOverride;
  if (!sender) {
    await setStatus("paused");
    return result;
  }

  // Tageslimit („Wie viele pro Tag?“): nur so viele, wie heute (Berliner Kalendertag) noch frei sind
  let limit = c.batch_size;
  if (c.daily_limit) {
    const dayStart = berlinToUtc(berlinYmd(now), "00:00").toISOString();
    const { count: sentToday } = await db
      .from("campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("campaign_id", c.id)
      .in("status", ["sent", "sending"])
      .gte("sent_at", dayStart);
    limit = Math.min(limit, c.daily_limit - (sentToday ?? 0));
    if (limit <= 0) return result;
  }

  const quarter = quarterOf(now);
  const { data: batch, error } = await db.rpc("campaign_claim_batch", {
    p_business_id: businessId,
    p_campaign_id: c.id,
    p_quarter: quarter,
    p_limit: limit,
  });
  if (error) throw new Error("Paket konnte nicht reserviert werden");

  for (const r of batch ?? []) {
    const params = [firstName(r.display_name) || "du"];
    try {
      await sender.send({
        businessId,
        contactId: r.contact_id,
        displayName: r.display_name,
        phone: r.phone,
        chatwootContactId: r.chatwoot_contact_id ? Number(r.chatwoot_contact_id) : null,
        template: { name: template.name, language: template.language, category: template.category, body: template.body },
        params,
        rendered: renderTemplate(template.body, params),
      });
      await db.rpc("campaign_complete_recipient", { p_business_id: businessId, p_recipient_id: r.recipient_id, p_ok: true, p_quarter: quarter, p_error: "" });
      await db.from("usage_events").insert({
        business_id: businessId,
        kind: "whatsapp_template",
        cost_eur: config.costs.whatsappTemplateEur ?? 0,
      });
      result.sent++;
    } catch (e) {
      await db.rpc("campaign_complete_recipient", {
        p_business_id: businessId,
        p_recipient_id: r.recipient_id,
        p_ok: false,
        p_quarter: quarter,
        p_error: e instanceof Error ? e.message.slice(0, 120) : "Fehler",
      });
      result.failed++;
    }
  }

  const { count } = await db.from("campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "queued");
  if ((count ?? 0) === 0) await setStatus("completed");
  return result;
}
