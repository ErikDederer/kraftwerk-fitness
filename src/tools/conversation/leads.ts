import "server-only";
import { createHash } from "node:crypto";
import { cleanLeadFields, leadSummary, missingLeadFields, usableContactName } from "@/domain/leads";
import { getBusinessPackage } from "@/server/branches";
import { notifyAdmins } from "@/server/email/notify";
import { newInquiryEmail } from "@/server/email/templates";
import type { HandlerMap } from ".";

export const leadHandlers: HandlerMap = {
  /**
   * Nimmt eine Anfrage auf. Felder werden gegen lead_fields des Branchenpakets geprüft;
   * Name und Erreichbarkeit ergänzt der Server aus dem Kontakt, falls der Kanal sie schon kennt
   * (WhatsApp: Telefonnummer) – das Modell bekommt diese Daten nie zu sehen.
   */
  async create_inquiry(ctx, args) {
    const pkg = await getBusinessPackage(ctx.db, ctx.businessId);
    if (!pkg.lead_fields.length) return { result: { error: "Anfragen sind für diesen Betrieb nicht eingerichtet" } };

    const fields = cleanLeadFields({ ...(ctx.state.lead?.fields ?? {}), ...args.fields }, pkg.lead_fields);
    const { data: contact } = await ctx.db
      .from("contacts")
      .select("display_name, phone, is_test")
      .eq("id", ctx.contactId)
      .eq("business_id", ctx.businessId)
      .maybeSingle();
    if (!fields.contact && contact?.phone && pkg.lead_fields.some((f) => f.key === "contact")) fields.contact = contact.phone;
    const name = usableContactName(contact?.display_name);
    if (!fields.name && name && pkg.lead_fields.some((f) => f.key === "name")) fields.name = name;

    const missing = missingLeadFields(fields, pkg.lead_fields);
    if (missing.length) {
      // Zwischenstand merken, damit die nächste Antwort nur noch das Fehlende ergänzt
      ctx.state = { ...ctx.state, lead: { fields } };
      return { result: { error: "Es fehlen noch Angaben", missing: missing.map((f) => ({ key: f.key, label: f.label })) } };
    }

    const digest = createHash("sha256").update(JSON.stringify(Object.entries(fields).sort())).digest("hex").slice(0, 32);
    const { data, error } = await ctx.db.rpc("create_inquiry", {
      p_business_id: ctx.businessId,
      p_contact_id: ctx.contactId,
      p_conversation_id: ctx.conversationId,
      p_fields: fields,
      p_idempotency_key: `conv:${ctx.conversationId}:${digest}`,
    });
    const status = data?.[0]?.status;
    if (error || !status || status === "invalid") return { result: { error: "Anfrage konnte nicht aufgenommen werden" } };
    if (status === "too_many") return { result: { error: "Zu viele Anfragen in diesem Gespräch – bitte an das Team übergeben" } };

    // Team per E-Mail informieren (nur echte, neu angelegte Anfragen) – ohne Inhalte der Anfrage
    if (status === "created" && !contact?.is_test) {
      try {
        const [{ count }, { data: business }] = await Promise.all([
          ctx.db.from("inquiries").select("id", { count: "exact", head: true }).eq("business_id", ctx.businessId).eq("status", "new").eq("is_test", false),
          ctx.db.from("businesses").select("name, assistant_name").eq("id", ctx.businessId).single(),
        ]);
        await notifyAdmins(ctx.db, ctx.config, ctx.businessId, "new_inquiry", (to) =>
          newInquiryEmail({ to, businessName: business?.name ?? "deinen Betrieb", assistantName: business?.assistant_name ?? "Deine Assistentin", openCount: count ?? 1, baseUrl: ctx.config.baseUrl }),
        );
      } catch {
        /* Die Anfrage ist gespeichert und steht in der App – eine fehlende E-Mail ändert daran nichts */
      }
    }

    const { lead: _done, ...rest } = ctx.state;
    void _done;
    ctx.state = rest;
    // Zusammenfassung ohne Name und Erreichbarkeit – beides kennt die Kundin, und Kontaktdaten gehören nicht erneut in den Verlauf
    return {
      result: {
        status: "created",
        summary: leadSummary(fields, pkg.lead_fields)
          .filter((l) => l.key !== "contact" && l.key !== "name")
          .map((l) => ({ label: l.label, value: l.value.slice(0, 160) })),
      },
    };
  },

  /** Externer Buchungslink (eigene Buchungssoftware des Betriebs): wird vom Server als eigene Nachricht gesendet. */
  async get_booking_link(ctx) {
    const { data } = await ctx.db.from("businesses").select("external_booking_url").eq("id", ctx.businessId).single();
    const url = data?.external_booking_url;
    if (!url) return { result: { error: "Kein Buchungslink hinterlegt" } };
    const sent = await ctx.appendAssistant(ctx.texts.bookingLink(url), { kind: "booking_link" });
    if (!sent) return { result: { error: "Gespräch wird inzwischen vom Team betreut" } };
    return { result: { status: "sent" } };
  },
};
