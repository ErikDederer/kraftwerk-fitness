import "server-only";
import { z } from "zod";
import { TIME_OF_DAY_WINDOWS } from "@/domain/date-hints";
import { computeSlots, pickSuggestions } from "@/domain/slots";
import { addDaysYmd, berlinToUtc, berlinYmd, formatSlotLong } from "@/lib/time";
import { findLinkByBusiness, type ClientFactory } from "@/server/chatwoot/links";
import { deliverOutbox } from "@/server/chatwoot/outbox";
import type { AppConfig } from "@/server/config";
import { getCrmProvider } from "@/server/crm";
import type { Db } from "@/server/supabase/clients";
import { knowledgeTopic } from "@/tools/schemas";
import { SERVICE_CODE_RE } from "@/assistant/types";

/**
 * Betriebsweite Werkzeuge (ohne laufendes Gespräch) – Grundlage des MCP-Endpunkts.
 * Der Betrieb stammt IMMER aus dem Serverkontext (MCP-Token), nie aus Argumenten.
 * Alle Schemas sind strikt. Schreibende Werkzeuge brauchen den Scope „write“ und werden protokolliert.
 */
export type BusinessToolContext = {
  db: Db;
  config: AppConfig;
  businessId: string;
  scopes: readonly ("read" | "write")[];
  clientFactory: ClientFactory;
  now: Date;
  /** Bezeichnung für Audit (z. B. Token-Name) */
  actor: string;
};

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

type BusinessTool<S extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  scope: "read" | "write";
  input: S;
  handler: (ctx: BusinessToolContext, args: z.infer<S>) => Promise<Record<string, unknown>>;
};

function tool<S extends z.ZodObject>(t: BusinessTool<S>): BusinessTool<z.ZodObject> {
  return t as unknown as BusinessTool<z.ZodObject>;
}

const uuid = z.uuid();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format YYYY-MM-DD");
const contactRef = z.string().min(1).max(60).describe("Kontakt-ID aus crm_find_contacts");

async function audit(ctx: BusinessToolContext, action: string, entity: { type: string; id?: string }, details: Record<string, unknown> = {}) {
  await ctx.db.from("audit_events").insert({
    business_id: ctx.businessId,
    actor_type: "system",
    action,
    entity_type: entity.type,
    entity_id: entity.id ?? null,
    details: { via: "mcp", actor: ctx.actor.slice(0, 60), ...details } as never,
  });
}

async function chatwootConversation(ctx: BusinessToolContext, conversationId: string) {
  const { data } = await ctx.db
    .from("conversations")
    .select("id, status, ai_epoch, chatwoot_conversation_id")
    .eq("business_id", ctx.businessId)
    .eq("id", conversationId)
    .maybeSingle();
  if (!data) throw new ToolError("Gespräch nicht gefunden");
  return data;
}

async function deliver(ctx: BusinessToolContext) {
  const link = await findLinkByBusiness(ctx.db, ctx.businessId);
  if (link) await deliverOutbox(ctx.db, link, ctx.clientFactory(link));
}

export const BUSINESS_TOOLS: BusinessTool<z.ZodObject>[] = [
  // ── Wissen & Regeln ────────────────────────────────────────────────────
  tool({
    name: "knowledge_get",
    title: "Wissen & Regeln lesen",
    description: "Liefert die hinterlegten Betriebsinformationen (alle Themen oder ein bestimmtes). Nur diese Inhalte sind verbindlich.",
    scope: "read",
    input: z.object({ topic: knowledgeTopic.optional() }).strict(),
    async handler(ctx, { topic }) {
      let q = ctx.db.from("knowledge_items").select("key, title, content, updated_at").eq("business_id", ctx.businessId).order("sort");
      if (topic) q = q.eq("key", topic);
      const { data } = await q;
      const { data: business } = await ctx.db.from("businesses").select("name, assistant_name, address_form, assistant_enabled").eq("id", ctx.businessId).single();
      return { business, items: data ?? [] };
    },
  }),

  // ── CRM ───────────────────────────────────────────────────────────────
  tool({
    name: "crm_find_contacts",
    title: "Kontakte suchen",
    description: "Sucht Kontakte nach Name oder vollständiger Telefonnummer. Telefonnummern werden maskiert zurückgegeben.",
    scope: "read",
    input: z.object({ query: z.string().max(60), limit: z.number().int().min(1).max(25).optional() }).strict(),
    async handler(ctx, { query, limit }) {
      const crm = await getCrmProvider(ctx.db, ctx.config, ctx.businessId);
      return { provider: crm.name, simulated: crm.simulated, contacts: await crm.findContacts(ctx.businessId, query, limit ?? 10) };
    },
  }),
  tool({
    name: "crm_get_contact",
    title: "Kontakt-Details",
    description: "Details zu einem Kontakt: Status, Online-Anmeldung, letzte Besuche, kommende Termine.",
    scope: "read",
    input: z.object({ contact_id: contactRef }).strict(),
    async handler(ctx, { contact_id }) {
      const crm = await getCrmProvider(ctx.db, ctx.config, ctx.businessId);
      if (crm.name === "internal" && !uuid.safeParse(contact_id).success) throw new ToolError("Ungültige Kontakt-ID");
      const contact = await crm.getContact(ctx.businessId, contact_id);
      if (!contact) throw new ToolError("Kontakt nicht gefunden");
      return { provider: crm.name, simulated: crm.simulated, contact };
    },
  }),
  tool({
    name: "crm_list_visits",
    title: "Besuche (Check-ins)",
    description: "Letzte Besuche eines Kontakts laut Buchungssoftware. null = von diesem CRM nicht erfasst.",
    scope: "read",
    input: z.object({ contact_id: contactRef, limit: z.number().int().min(1).max(50).optional() }).strict(),
    async handler(ctx, { contact_id, limit }) {
      const crm = await getCrmProvider(ctx.db, ctx.config, ctx.businessId);
      return { provider: crm.name, simulated: crm.simulated, visits: await crm.listVisits(ctx.businessId, contact_id, limit ?? 10) };
    },
  }),
  tool({
    name: "crm_available_slots",
    title: "Freie Zeiten",
    description: "Freie Termine für eine Leistung in einem Zeitraum (höchstens 14 Tage, maximal 10 Vorschläge).",
    scope: "read",
    input: z
      .object({
        service: z.string().regex(SERVICE_CODE_RE),
        date_from: ymd,
        date_to: ymd,
        time_of_day: z.enum(["morning", "midday", "afternoon", "evening", "any"]).optional(),
        party_size: z.number().int().min(1).max(50).optional(),
      })
      .strict(),
    async handler(ctx, args) {
      const today = berlinYmd(ctx.now);
      const from = args.date_from < today ? today : args.date_from;
      let to = args.date_to < from ? from : args.date_to;
      if (to > addDaysYmd(from, 14)) to = addDaysYmd(from, 14);
      const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
      const [service, resources, lead] = await Promise.all([
        scheduling.getService(ctx.businessId, args.service),
        scheduling.getResources(ctx.businessId),
        scheduling.getBookingLeadMinutes(ctx.businessId),
      ]);
      if (!service || !resources.length) return { service: args.service, slots: [] };
      const ids = resources.map((t) => t.id);
      const { rules, busy } = await scheduling.getAvailability(ctx.businessId, ids, berlinToUtc(from, "00:00"), berlinToUtc(addDaysYmd(to, 1), "00:00"));
      const tod = args.time_of_day ?? "any";
      const slots = pickSuggestions(
        computeSlots({
          rules,
          busy,
          durationMinutes: service.durationMinutes,
          dateFrom: from,
          dateTo: to,
          now: ctx.now,
          leadMinutes: lead,
          resourceIds: ids,
          capacities: new Map(resources.map((r) => [r.id, { capacity: r.capacity, shared: r.shared }])),
          partySize: args.party_size,
          window: tod === "any" ? undefined : TIME_OF_DAY_WINDOWS[tod],
        }),
        10,
      );
      const names = new Map(resources.map((t) => [t.id, t.name]));
      return {
        service: service.name,
        slots: slots.map((s) => ({
          starts_at: s.startsAt.toISOString(),
          label: formatSlotLong(s.startsAt),
          resource_id: s.resourceId,
          resource: names.get(s.resourceId) ?? "",
        })),
      };
    },
  }),
  tool({
    name: "crm_create_booking",
    title: "Buchen",
    description: "Bucht einen Termin verbindlich (atomar, Überschneidungsschutz). Nur nach ausdrücklicher Zustimmung der Person. Gleicher idempotency_key = keine Doppelbuchung.",
    scope: "write",
    input: z
      .object({
        contact_id: uuid,
        service: z.string().regex(SERVICE_CODE_RE),
        resource_id: uuid,
        starts_at: z.iso.datetime({ offset: true }),
        party_size: z.number().int().min(1).max(50).optional(),
        idempotency_key: z.string().min(8).max(120),
      })
      .strict(),
    async handler(ctx, args) {
      const scheduling = (await getCrmProvider(ctx.db, ctx.config, ctx.businessId)).scheduling;
      const service = await scheduling.getService(ctx.businessId, args.service);
      if (!service) throw new ToolError("Leistung nicht buchbar");
      const { data: contact } = await ctx.db.from("contacts").select("id").eq("business_id", ctx.businessId).eq("id", args.contact_id).maybeSingle();
      if (!contact) throw new ToolError("Kontakt nicht gefunden");
      const r = await scheduling.book({
        businessId: ctx.businessId,
        contactId: args.contact_id,
        conversationId: null,
        resourceId: args.resource_id,
        serviceId: service.id,
        startsAt: new Date(args.starts_at).toISOString(),
        partySize: args.party_size,
        idempotencyKey: `mcp:${args.idempotency_key}`,
        createdBy: "staff",
      });
      await audit(ctx, "mcp.booking_create", { type: "contact", id: args.contact_id }, { status: r.status });
      return { status: r.status, booking_id: r.bookingId ?? null };
    },
  }),

  // ── Einwilligungen / Abmeldungen ──────────────────────────────────────
  tool({
    name: "consent_status",
    title: "Einwilligungen eines Kontakts",
    description: "Status der Einwilligungen (Erinnerung, Marketing) eines Kontakts. Ohne Eintrag gilt: keine Einwilligung.",
    scope: "read",
    input: z.object({ contact_id: uuid }).strict(),
    async handler(ctx, { contact_id }) {
      const { data } = await ctx.db
        .from("communication_permissions")
        .select("kind, status, source, updated_at")
        .eq("business_id", ctx.businessId)
        .eq("contact_id", contact_id);
      const byKind = Object.fromEntries((data ?? []).map((p) => [p.kind, p]));
      return {
        followup: byKind.followup ?? { status: "none" },
        marketing: byKind.marketing ?? { status: "none" },
        may_send_marketing: byKind.marketing?.status === "granted",
      };
    },
  }),
  tool({
    name: "consent_record_opt_out",
    title: "Abmeldung speichern",
    description: "Speichert, dass der Kontakt dieses Gesprächs keine Erinnerungen oder Werbung mehr möchte (sofort wirksam).",
    scope: "write",
    input: z.object({ conversation_id: uuid }).strict(),
    async handler(ctx, { conversation_id }) {
      const { data: conv } = await ctx.db
        .from("conversations")
        .select("id, contact_id")
        .eq("business_id", ctx.businessId)
        .eq("id", conversation_id)
        .maybeSingle();
      if (!conv) throw new ToolError("Gespräch nicht gefunden");
      const { data, error } = await ctx.db.rpc("channel_record_opt_out", {
        p_business_id: ctx.businessId,
        p_contact_id: conv.contact_id,
        p_conversation_id: conv.id,
        p_message_id: null as never,
      });
      if (error) throw new ToolError("Abmeldung konnte nicht gespeichert werden");
      await audit(ctx, "mcp.opt_out", { type: "contact", id: conv.contact_id });
      return { status: data ? "recorded" : "already_recorded" };
    },
  }),

  // ── Gespräche & Chatwoot ──────────────────────────────────────────────
  tool({
    name: "conversations_list",
    title: "Gespräche auflisten",
    description: "Neueste Gespräche des Betriebs (ohne Nachrichteninhalte), optional nach Status gefiltert.",
    scope: "read",
    input: z
      .object({
        status: z.enum(["ai_active", "awaiting_reply", "team_required", "team_active", "closed"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .strict(),
    async handler(ctx, { status, limit }) {
      let q = ctx.db
        .from("conversations")
        .select("id, status, channel, handoff_reason, last_message_at, chatwoot_conversation_id, contacts(id, display_name)")
        .eq("business_id", ctx.businessId)
        .order("last_message_at", { ascending: false })
        .limit(limit ?? 20);
      if (status) q = q.eq("status", status);
      const { data } = await q;
      return { conversations: data ?? [] };
    },
  }),
  tool({
    name: "chatwoot_reply",
    title: "Im Kanal antworten",
    description: "Sendet eine Antwort im Namen des Teams im ursprünglichen Kanal (über die Team-Inbox).",
    scope: "write",
    input: z.object({ conversation_id: uuid, text: z.string().trim().min(1).max(2000) }).strict(),
    async handler(ctx, { conversation_id, text }) {
      const conv = await chatwootConversation(ctx, conversation_id);
      if (!conv.chatwoot_conversation_id) throw new ToolError("Gespräch ist nicht mit der Team-Inbox verbunden");
      const { data, error } = await ctx.db
        .from("messages")
        .insert({ business_id: ctx.businessId, conversation_id: conv.id, role: "staff", body: text, meta: { via: "mcp" } })
        .select("id")
        .single();
      if (error || !data) throw new ToolError("Antwort konnte nicht gespeichert werden");
      await ctx.db.from("usage_events").insert({ business_id: ctx.businessId, kind: "whatsapp_outbound" });
      await ctx.db.from("conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conv.id).eq("business_id", ctx.businessId);
      await audit(ctx, "mcp.reply", { type: "conversation", id: conv.id });
      await deliver(ctx);
      const { data: m } = await ctx.db.from("messages").select("delivery_status").eq("id", data.id).single();
      return { message_id: data.id, delivery_status: m?.delivery_status ?? "pending" };
    },
  }),
  tool({
    name: "chatwoot_label",
    title: "Gespräch labeln",
    description: "Fügt dem Gespräch in der Team-Inbox Labels hinzu (vorhandene bleiben erhalten).",
    scope: "write",
    input: z
      .object({ conversation_id: uuid, labels: z.array(z.string().regex(/^[a-z0-9_-]{1,40}$/)).min(1).max(5) })
      .strict(),
    async handler(ctx, { conversation_id, labels }) {
      const conv = await chatwootConversation(ctx, conversation_id);
      if (!conv.chatwoot_conversation_id) throw new ToolError("Gespräch ist nicht mit der Team-Inbox verbunden");
      const link = await findLinkByBusiness(ctx.db, ctx.businessId);
      const client = link ? ctx.clientFactory(link) : null;
      if (!client) throw new ToolError("Team-Inbox nicht konfiguriert");
      await client.addLabels(Number(conv.chatwoot_conversation_id), labels);
      await audit(ctx, "mcp.label", { type: "conversation", id: conv.id }, { labels });
      return { status: "labeled", labels };
    },
  }),
  tool({
    name: "chatwoot_handoff",
    title: "An das Team übergeben",
    description: "Übergibt ein von der Assistenz betreutes Gespräch an das Team (Status, Label, Team, Notiz). Die Assistenz antwortet danach nicht mehr.",
    scope: "write",
    input: z.object({ conversation_id: uuid, reason: z.string().trim().min(3).max(200) }).strict(),
    async handler(ctx, { conversation_id, reason }) {
      const conv = await chatwootConversation(ctx, conversation_id);
      if (conv.status !== "ai_active") return { status: "not_needed", conversation_status: conv.status };
      const { data } = await ctx.db.rpc("assistant_handoff", {
        p_business_id: ctx.businessId,
        p_conversation_id: conv.id,
        p_expected_epoch: conv.ai_epoch,
        p_reason: reason,
        p_customer_text: null as never,
      });
      if (!data) return { status: "conflict" };
      await audit(ctx, "mcp.handoff", { type: "conversation", id: conv.id });
      await deliver(ctx);
      return { status: "handed_off" };
    },
  }),

  // ── Budget ────────────────────────────────────────────────────────────
  tool({
    name: "budget_status",
    title: "Nutzung & Budget",
    description: "Nutzung im laufenden Monat (Modellaufrufe, Nachrichten) und – falls konfiguriert – geschätzte Kosten und Budget.",
    scope: "read",
    input: z.object({}).strict(),
    async handler(ctx) {
      const ymdNow = berlinYmd(ctx.now);
      const since = berlinToUtc(`${ymdNow.slice(0, 8)}01` as never, "00:00").toISOString();
      const { data } = await ctx.db.from("usage_events").select("kind, units").eq("business_id", ctx.businessId).gte("created_at", since).limit(50_000);
      const sum = (k: string) => (data ?? []).filter((e) => e.kind === k);
      const modelTokens = sum("model_call").reduce((a, e) => a + e.units, 0);
      return {
        period_start: since,
        model_calls: sum("model_call").length,
        model_tokens: modelTokens,
        messages_outbound: sum("whatsapp_outbound").length,
        messages_inbound: sum("whatsapp_inbound").length,
      };
    },
  }),
];

export const BUSINESS_TOOL_MAP = new Map(BUSINESS_TOOLS.map((t) => [t.name, t]));

export function businessToolJsonSchema(t: BusinessTool<z.ZodObject>): Record<string, unknown> {
  return z.toJSONSchema(t.input, { target: "draft-7" }) as Record<string, unknown>;
}

export type BusinessToolResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

/** Validiert, prüft den Scope und führt ein Betriebswerkzeug aus. */
export async function callBusinessTool(ctx: BusinessToolContext, name: string, args: unknown): Promise<BusinessToolResult> {
  const t = BUSINESS_TOOL_MAP.get(name);
  if (!t) return { ok: false, error: "Unbekanntes Werkzeug" };
  if (t.scope === "write" && !ctx.scopes.includes("write")) return { ok: false, error: "Für dieses Werkzeug fehlt die Berechtigung „write“" };
  const parsed = t.input.safeParse(args ?? {});
  if (!parsed.success) {
    return { ok: false, error: `Ungültige Argumente: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ").slice(0, 300)}` };
  }
  try {
    return { ok: true, data: await t.handler(ctx, parsed.data) };
  } catch (e) {
    if (e instanceof ToolError) return { ok: false, error: e.message };
    if (e instanceof Error && e.name === "CrmNotConfiguredError") return { ok: false, error: e.message };
    return { ok: false, error: "Interner Fehler" };
  }
}
