import "server-only";
import type { HandlerMap } from ".";

export const membershipHandlers: HandlerMap = {
  async get_membership_status(ctx) {
    const { data } = await ctx.db
      .from("membership_flows")
      .select("status")
      .eq("business_id", ctx.businessId)
      .eq("contact_id", ctx.contactId)
      .maybeSingle();
    const status = data?.status ?? "not_sent";
    return { result: { status, message: ctx.texts.membershipStatus[status as keyof typeof ctx.texts.membershipStatus] ?? ctx.texts.membershipStatus.unknown } };
  },

  async get_membership_link(ctx) {
    const { data, error } = await ctx.db.rpc("channel_prepare_membership_link", {
      p_business_id: ctx.businessId,
      p_contact_id: ctx.contactId,
      p_conversation_id: ctx.conversationId,
    });
    const row = data?.[0];
    if (error || !row) return { result: { error: "Link derzeit nicht verfügbar" } };
    if (row.status === "already_member") return { result: { status: "already_member" } };

    // Der Link wird ausschließlich vom Server erzeugt und als eigene Nachricht gesendet
    const url = `${ctx.config.baseUrl}/mitgliedschaft/${row.token}`;
    const sent = await ctx.appendAssistant(
      ctx.texts.membershipLink(url),
      { kind: "membership_link" },
    );
    if (!sent) return { result: { error: "Gespräch wird inzwischen vom Team betreut" } };

    // Einwilligungsfrage nur, wenn eine Erinnerung überhaupt zulässig wäre
    const [{ data: business }, { data: perm }, { data: existing }] = await Promise.all([
      ctx.db.from("businesses").select("followup_enabled").eq("id", ctx.businessId).single(),
      ctx.db.from("communication_permissions").select("status").eq("business_id", ctx.businessId).eq("contact_id", ctx.contactId).eq("kind", "followup").maybeSingle(),
      ctx.db.from("scheduled_followups").select("id").eq("business_id", ctx.businessId).eq("contact_id", ctx.contactId).eq("kind", "membership_reminder").maybeSingle(),
    ]);
    if (business?.followup_enabled && perm?.status !== "revoked" && !existing && row.status === "sent") {
      ctx.postReply = { text: ctx.texts.consentQuestion, awaiting: "followup_consent" };
    }
    return { result: { status: "sent" } };
  },
};
