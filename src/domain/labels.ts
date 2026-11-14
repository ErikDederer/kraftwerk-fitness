import type { Vocabulary } from "@/domain/branches";
export type ConversationStatus = "ai_active" | "awaiting_reply" | "team_required" | "team_active" | "closed";
export type ContactSource =
  | "website"
  | "instagram_form"
  | "import"
  | "whatsapp_link"
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "web_widget"
  | "other"
  | "lead_ad"
  | "whatsapp_ad";
export type MembershipStatus = "not_sent" | "sent" | "completed" | "unknown";

export const STATUS_LABELS: Record<ConversationStatus, string> = {
  ai_active: "KI aktiv",
  awaiting_reply: "Wartet auf Antwort",
  team_required: "Team erforderlich",
  team_active: "Vom Team übernommen",
  closed: "Abgeschlossen",
};

export const SOURCE_LABELS: Record<ContactSource, string> = {
  website: "Website",
  instagram_form: "Instagram-Formular",
  import: "Import",
  whatsapp_link: "WhatsApp-Link",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Messenger",
  web_widget: "Website-Chat",
  other: "Sonstiger Kanal",
  lead_ad: "Lead-Anzeige",
  whatsapp_ad: "WhatsApp-Anzeige",
};

/** Interessent·in vs. Kund·in – das Wort für Kund·in kommt aus dem Branchenpaket (z. B. „Gast“). */
export function lifecycleLabel(lifecycle: string | null | undefined, v: Pick<Vocabulary, "customer">): string {
  return lifecycle === "member" ? v.customer : "Interessent·in";
}

export const MEMBERSHIP_LABELS: Record<MembershipStatus, string> = {
  not_sent: "Link nicht gesendet",
  sent: "Link gesendet",
  completed: "Anmeldung abgeschlossen",
  unknown: "Status unklar",
};

/** „Wie erhalten?“ – Nachweis einer vom Team erfassten Einwilligung */
export const CONSENT_METHODS = ["reception", "form", "email", "phone", "other"] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];
export const CONSENT_METHOD_LABELS: Record<ConsentMethod, string> = {
  reception: "Am Empfang (mündlich)",
  form: "Anmelde- oder Einwilligungsformular",
  email: "Per E-Mail",
  phone: "Telefonisch",
  other: "Anders",
};

export const FOLLOWUP_LABELS = {
  scheduled: "Geplant",
  sent: "Gesendet",
  cancelled: "Storniert",
  skipped: "Nicht gesendet",
} as const;

export function isConversationStatus(v: unknown): v is ConversationStatus {
  return typeof v === "string" && v in STATUS_LABELS;
}

export type Channel = "whatsapp" | "instagram" | "facebook" | "web" | "email" | "other";

export const CHANNEL_LABELS: Record<Channel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Messenger",
  web: "Website-Chat",
  email: "E-Mail",
  other: "Chat",
};

/** Kanal, über den ein (Test-)Kontakt aus dieser Quelle schreibt. */
export function channelForSource(source: ContactSource): Channel {
  switch (source) {
    case "instagram":
    case "instagram_form":
      return "instagram";
    case "facebook":
      return "facebook";
    case "website":
    case "web_widget":
      return "web";
    case "whatsapp":
    case "whatsapp_link":
    case "import":
      return "whatsapp";
    default:
      return "other";
  }
}

export function isChannel(v: unknown): v is Channel {
  return typeof v === "string" && v in CHANNEL_LABELS;
}

export type PermissionRecord = {
  kind: string;
  status: string;
  source: string;
  updated_at: string;
  consent_method?: string | null;
  consent_note?: string | null;
  consent_at?: string | null;
};

/**
 * Nachweis in einem Satz: wer/wie/wann eingewilligt oder widersprochen hat.
 * `format` formatiert Zeitpunkte (Berliner Zeit), damit die Domäne keine Zeitzonenlogik braucht.
 */
export function permissionEvidence(p: PermissionRecord | undefined, format: (iso: string) => string): string | null {
  if (!p) return null;
  if (p.status === "revoked") return `Widersprochen am ${format(p.updated_at)}`;
  const at = format(p.consent_at ?? p.updated_at);
  const note = p.consent_note ? ` („${p.consent_note}“)` : "";
  switch (p.source) {
    case "staff": {
      const how = p.consent_method && p.consent_method in CONSENT_METHOD_LABELS ? CONSENT_METHOD_LABELS[p.consent_method as ConsentMethod] : "vom Team erfasst";
      return `Eingewilligt am ${at} · ${how}${note}`;
    }
    case "chat_consent":
      return `Im Chat zugestimmt am ${at}`;
    case "import":
      return `Laut importierter Liste${note}`;
    default:
      return `Eingewilligt am ${at}`;
  }
}
