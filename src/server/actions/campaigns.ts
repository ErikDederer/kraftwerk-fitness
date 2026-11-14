"use server";

import { publicDemoBlock } from "@/server/demo/public-demo";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasFeature, nextQuarterStartLabel, quarterOf } from "@/domain/pricing";
import { AuthorizationError, requireStaff, type StaffContext } from "@/server/auth/context";
import { getBusinessBilling } from "@/server/billing/budget";
import { countAudience, persistImport, queueReactivationRecipients, readContactFile, type ImportSummary } from "@/server/campaigns/import";
import { runCampaignBatch } from "@/server/campaigns/runner";
import { rateLimit } from "@/server/rate-limit";
import { createServiceClient } from "@/server/supabase/clients";
import type { ActionResult } from "./inbox";

/**
 * Kampagnen, Vorlagen, Import, Budgetregel – nur Inhaber·in/Admin.
 * Schreibzugriffe nach Rollen- (und ggf. Tarif-)Prüfung über den Service-Client, jede Abfrage business-gebunden.
 */
async function admin<T>(key: string, fn: (ctx: StaffContext) => Promise<ActionResult<T>>, limit = 30): Promise<ActionResult<T>> {
  try {
    const ctx = await requireStaff(["owner", "admin"]);
    if (!(await rateLimit(`${key}:${ctx.userId}`, limit, 60_000)).ok) return { ok: false, error: "Zu viele Aktionen. Bitte kurz warten." };
    return await fn(ctx);
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.message };
    return { ok: false, error: "Aktion fehlgeschlagen." };
  }
}

const done = <T>(data?: T): ActionResult<T> => {
  revalidatePath("/zurueckholen");
  return { ok: true, data };
};

async function requireCampaignFeature(ctx: StaffContext): Promise<string | null> {
  const billing = await getBusinessBilling(createServiceClient(), ctx.businessId, new Date());
  return hasFeature(billing.plan, "campaigns") ? null : "„Kunden zurückholen“ ist im Tarif Pro enthalten.";
}

// ── Budgetregel ──────────────────────────────────────────────────────────
export async function setOveragePolicy(policy: string): Promise<ActionResult> {
  return admin("billing", async (ctx) => {
    const p = z.enum(["stop_marketing", "pay_as_you_go"]).safeParse(policy);
    if (!p.success) return { ok: false, error: "Ungültige Einstellung." };
    // RLS + Spaltenrecht: nur overage_policy, nur Inhaber·in/Admin
    const { data, error } = await ctx.db.from("business_subscriptions").update({ overage_policy: p.data }).eq("business_id", ctx.businessId).select("business_id");
    if (error || !data?.length) return { ok: false, error: "Kein Abo für diesen Betrieb." };
    return done();
  });
}

export async function acknowledgeBudgetAlert(alertId: string): Promise<ActionResult> {
  return admin("billing", async (ctx) => {
    if (!z.uuid().safeParse(alertId).success) return { ok: false, error: "Ungültig." };
    await ctx.db.from("budget_alerts").update({ acknowledged_at: new Date().toISOString() }).eq("business_id", ctx.businessId).eq("id", alertId);
    revalidatePath("/", "layout");
    return done();
  });
}

// ── Vorlagen ─────────────────────────────────────────────────────────────
const templateSchema = z.object({
  // Ohne Namen vergeben wir einen (Meta verlangt Kleinbuchstaben, Ziffern und _)
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,60}$/, { error: "Name: Kleinbuchstaben, Ziffern und _ (wie bei Meta)" })
    .optional(),
  category: z.enum(["marketing", "utility"]).default("marketing"),
  body: z.string().trim().min(10).max(1024),
});

export async function createTemplate(input: z.input<typeof templateSchema>): Promise<ActionResult> {
  return admin("templates", async (ctx) => {
    const parsed = templateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültige Vorlage." };
    if (!/stopp/i.test(parsed.data.body) && parsed.data.category === "marketing") {
      return { ok: false, error: "Bitte einen Abmeldehinweis ergänzen, z. B. „Keine Nachrichten mehr? Antworte mit STOPP.“" };
    }
    const name = parsed.data.name ?? `kunden_zurueck_${Date.now().toString(36)}`;
    const { error } = await createServiceClient().from("message_templates").insert({ business_id: ctx.businessId, ...parsed.data, name, language: "de" });
    if (error) return { ok: false, error: error.code === "23505" ? "Eine Vorlage mit diesem Namen gibt es bereits." : "Speichern nicht möglich." };
    return done();
  });
}

/**
 * Status einer Vorlage. Freigaben erteilt Meta; „freigegeben“ darf nur gesetzt werden, wenn die Vorlage
 * in WhatsApp Manager/Chatwoot bestätigt ist (Hinweis in der Oberfläche).
 */
export async function setTemplateStatus(templateId: string, status: string): Promise<ActionResult> {
  return admin("templates", async (ctx) => {
    const p = z.object({ id: z.uuid(), status: z.enum(["draft", "submitted", "approved", "rejected"]) }).safeParse({ id: templateId, status });
    if (!p.success) return { ok: false, error: "Ungültig." };
    const db = createServiceClient();
    const { data } = await db.from("message_templates").update({ status: p.data.status }).eq("business_id", ctx.businessId).eq("id", p.data.id).select("id");
    if (!data?.length) return { ok: false, error: "Vorlage nicht gefunden." };
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "template.status", entity_type: "template", entity_id: p.data.id, details: { status: p.data.status } });
    return done();
  });
}

// ── Import ───────────────────────────────────────────────────────────────
export async function importContacts(formData: FormData): Promise<ActionResult<ImportSummary>> {
  // In der öffentlichen Demo gesperrt (wirkt nach außen, verändert Konten oder nimmt echte Daten auf)
  const demoBlock = publicDemoBlock();
  if (demoBlock) return demoBlock;
  return admin(
    "import",
    async (ctx) => {
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Bitte eine Datei auswählen." };
      if (formData.get("confirm") !== "on") {
        return { ok: false, error: "Bitte bestätigen, dass die Einwilligungen dokumentiert vorliegen." };
      }
      const read = await readContactFile(file.name, Buffer.from(await file.arrayBuffer()));
      if (read.error || !read.rows) return { ok: false, error: read.error ?? "Datei nicht lesbar." };
      const summary = await persistImport(createServiceClient(), ctx.businessId, read.rows, file.name, ctx.userId);
      summary.issues = (read.issues ?? []).slice(0, 50);
      revalidatePath("/gespraeche");
      return done(summary);
    },
    5,
  );
}

// ── Kampagnen ────────────────────────────────────────────────────────────
const campaignSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["reactivation", "import"]),
  templateId: z.uuid(),
  inactiveDays: z.coerce.number().int().min(14).max(730).optional(),
  batchSize: z.coerce.number().int().min(1).max(50).default(20),
  dailyLimit: z.coerce.number().int().min(1).max(1000).optional(),
});

/** Legt eine Kampagne an und stellt die Empfänger zusammen (noch kein Versand). */
export async function createCampaign(input: z.input<typeof campaignSchema>): Promise<ActionResult<{ queued: number; id: string }>> {
  return admin("campaigns", async (ctx) => {
    const feature = await requireCampaignFeature(ctx);
    if (feature) return { ok: false, error: feature };
    const parsed = campaignSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Ungültige Angaben." };
    const v = parsed.data;
    if (v.kind === "reactivation" && !v.inactiveDays) return { ok: false, error: "Bitte die Inaktivität in Tagen angeben." };
    const db = createServiceClient();
    const { data: template } = await db.from("message_templates").select("id, category").eq("business_id", ctx.businessId).eq("id", v.templateId).maybeSingle();
    if (!template) return { ok: false, error: "Vorlage nicht gefunden." };
    const { data: campaign, error } = await db
      .from("campaigns")
      .insert({
        business_id: ctx.businessId,
        name: v.name,
        kind: v.kind,
        template_id: v.templateId,
        inactive_days: v.kind === "reactivation" ? v.inactiveDays : null,
        batch_size: v.dailyLimit ? Math.min(v.batchSize, v.dailyLimit) : v.batchSize,
        daily_limit: v.dailyLimit ?? null,
        created_by: ctx.userId,
      })
      .select("id")
      .single();
    if (error || !campaign) return { ok: false, error: "Kampagne konnte nicht angelegt werden." };

    let queued = 0;
    if (v.kind === "reactivation") {
      queued = await queueReactivationRecipients(db, ctx.businessId, campaign.id, v.inactiveDays!, new Date());
    } else {
      const { data: perms } = await db.from("communication_permissions").select("contact_id").eq("business_id", ctx.businessId).eq("kind", "marketing").eq("status", "granted").eq("source", "import").limit(10_000);
      const ids = (perms ?? []).map((p) => p.contact_id);
      for (let i = 0; i < ids.length; i += 500) {
        const { data } = await db
          .from("campaign_recipients")
          .upsert(ids.slice(i, i + 500).map((contact_id) => ({ business_id: ctx.businessId, campaign_id: campaign.id, contact_id })), { onConflict: "campaign_id,contact_id", ignoreDuplicates: true })
          .select("id");
        queued += data?.length ?? 0;
      }
    }
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: "campaign.created", entity_type: "campaign", entity_id: campaign.id, details: { kind: v.kind, queued } });
    return done({ queued, id: campaign.id });
  });
}

const previewSchema = z.object({
  kind: z.enum(["reactivation", "import"]),
  inactiveDays: z.coerce.number().int().min(14).max(730).optional(),
  dailyLimit: z.coerce.number().int().min(1).max(1000).default(25),
});

export type AudiencePreview = {
  eligible: number;
  blockedThisQuarter: number;
  withoutConsent: number;
  costEur: number;
  pricePerMessageEur: number;
  budgetLeftEur: number;
  days: number;
  /** z. B. „1. Januar 2027“ – ab dann ist wieder eine Nachricht je Person erlaubt */
  nextQuarter: string;
};

/** Vorschau für „Kunden zurückholen“: Anzahl, geschätzte Kosten, Dauer – ohne etwas anzulegen. */
export async function previewAudience(input: z.input<typeof previewSchema>): Promise<ActionResult<AudiencePreview>> {
  return admin("campaigns", async (ctx) => {
    const parsed = previewSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Ungültige Angaben." };
    const v = parsed.data;
    const db = createServiceClient();
    const now = new Date();
    const [counts, billing] = await Promise.all([
      countAudience(db, ctx.businessId, { kind: v.kind, inactiveDays: v.inactiveDays, quarter: quarterOf(now) }, now),
      getBusinessBilling(db, ctx.businessId, now),
    ]);
    const price = ctx.config.costs.whatsappTemplateEur ?? 0;
    return done({
      ...counts,
      pricePerMessageEur: price,
      costEur: Math.round(counts.eligible * price * 100) / 100,
      budgetLeftEur: Math.max(0, Math.round((billing.budget.budgetEur - billing.budget.spentEur) * 100) / 100),
      days: counts.eligible === 0 ? 0 : Math.ceil(counts.eligible / v.dailyLimit),
      nextQuarter: nextQuarterStartLabel(now),
    });
  });
}

const STATUS_TRANSITIONS: Record<string, string[]> = {
  start: ["draft", "paused", "paused_budget"],
  pause: ["running"],
  cancel: ["draft", "running", "paused", "paused_budget"],
};

export async function changeCampaign(campaignId: string, action: "start" | "pause" | "cancel"): Promise<ActionResult<{ sent?: number }>> {
  return admin("campaigns", async (ctx) => {
    if (!z.uuid().safeParse(campaignId).success || !(action in STATUS_TRANSITIONS)) return { ok: false, error: "Ungültig." };
    if (action === "start") {
      const feature = await requireCampaignFeature(ctx);
      if (feature) return { ok: false, error: feature };
    }
    const db = createServiceClient();
    const { data: c } = await db.from("campaigns").select("id, status, message_templates(status)").eq("business_id", ctx.businessId).eq("id", campaignId).maybeSingle();
    if (!c || !STATUS_TRANSITIONS[action].includes(c.status)) return { ok: false, error: "In diesem Zustand nicht möglich." };
    if (action === "start" && c.message_templates?.status !== "approved") {
      return { ok: false, error: "Die Vorlage ist noch nicht von Meta freigegeben." };
    }
    const next = action === "start" ? "running" : action === "pause" ? "paused" : "cancelled";
    await db.from("campaigns").update({ status: next, ...(action === "start" ? { started_at: new Date().toISOString() } : {}) }).eq("id", c.id).eq("business_id", ctx.businessId);
    await db.from("audit_events").insert({ business_id: ctx.businessId, actor_type: "staff", actor_user_id: ctx.userId, action: `campaign.${action}`, entity_type: "campaign", entity_id: c.id });
    let sent: number | undefined;
    // Erstes Paket sofort, weitere über den Scheduler (kleine Pakete)
    if (action === "start") sent = (await runCampaignBatch(db, ctx.config, ctx.businessId, c.id, new Date())).sent;
    return done({ sent });
  });
}
