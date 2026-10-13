import "server-only";
import type { HandlerMap } from "./tool-executors";

export const CONSENT_QUESTION =
  "Darf ich dich in 24 Stunden einmal kurz daran erinnern? Antworte einfach mit „Ja“ oder „Nein“. (Es bleibt bei dieser einen Erinnerung.)";

const STATUS_MESSAGES: Record<string, string> = {
  completed: "Laut unserem System ist deine Online-Anmeldung abgeschlossen. Willkommen bei uns!",
  sent: "Der Anmeldelink wurde dir geschickt. Eine Bestätigung über einen Abschluss liegt uns bisher nicht vor – falls du schon fertig bist, kann die Rückmeldung etwas dauern.",
  unknown: "Den aktuellen Stand deiner Anmeldung kann ich gerade nicht verlässlich sehen. Unser Team prüft das gern für dich.",
  not_sent: "Du hast von uns noch keinen Anmeldelink erhalten. Soll ich ihn dir schicken?",
};

export const membershipHandlers: HandlerMap = {
  async get_membership_status(ctx) {
    const { data } = await ctx.db
      .from("membership_flows")
      .select("status")
      .eq("studio_id", ctx.studioId)
      .eq("contact_id", ctx.contactId)
      .maybeSingle();
    const status = data?.status ?? "not_sent";
    return { result: { status, message: STATUS_MESSAGES[status] } };
  },

  async get_membership_link(ctx) {
    const { data, error } = await ctx.db.rpc("channel_prepare_membership_link", {
      p_studio_id: ctx.studioId,
      p_contact_id: ctx.contactId,
      p_conversation_id: ctx.conversationId,
    });
    const row = data?.[0];
    if (error || !row) return { result: { error: "Link derzeit nicht verfügbar" } };
    if (row.status === "already_member") return { result: { status: "already_member" } };

    // Der Link wird ausschließlich vom Server erzeugt und als eigene Nachricht gesendet
    const url = `${ctx.config.baseUrl}/mitgliedschaft/${row.token}`;
    const sent = await ctx.appendAssistant(
      `Hier ist dein persönlicher Link zur Online-Anmeldung:\n${url}\nDer Vertrag wird direkt beim Anmeldeanbieter abgeschlossen.`,
      { kind: "membership_link" },
    );
    if (!sent) return { result: { error: "Gespräch wird inzwischen vom Team betreut" } };

    // Einwilligungsfrage nur, wenn eine Erinnerung überhaupt zulässig wäre
    const [{ data: studio }, { data: perm }, { data: existing }] = await Promise.all([
      ctx.db.from("studios").select("followup_enabled").eq("id", ctx.studioId).single(),
      ctx.db.from("communication_permissions").select("status").eq("studio_id", ctx.studioId).eq("contact_id", ctx.contactId).eq("kind", "followup").maybeSingle(),
      ctx.db.from("scheduled_followups").select("id").eq("studio_id", ctx.studioId).eq("contact_id", ctx.contactId).eq("kind", "membership_reminder").maybeSingle(),
    ]);
    if (studio?.followup_enabled && perm?.status !== "revoked" && !existing && row.status === "sent") {
      ctx.postReply = { text: CONSENT_QUESTION, awaiting: "followup_consent" };
    }
    return { result: { status: "sent" } };
  },
};
