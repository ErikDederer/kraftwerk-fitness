export type ConversationStatus = "ai_active" | "team_required" | "team_active" | "closed";
export type ContactSource =
  | "website"
  | "instagram_form"
  | "import"
  | "whatsapp_link"
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "web_widget"
  | "other";
export type MembershipStatus = "not_sent" | "sent" | "completed" | "unknown";

export const STATUS_LABELS: Record<ConversationStatus, string> = {
  ai_active: "KI aktiv",
  team_required: "Team erforderlich",
  team_active: "Vom Team übernommen",
  closed: "Abgeschlossen",
};

export const STATUS_STYLES: Record<ConversationStatus, string> = {
  ai_active: "bg-status-ai-bg text-status-ai border-status-ai/20",
  team_required: "bg-status-team-required-bg text-status-team-required border-status-team-required/25",
  team_active: "bg-status-team-active-bg text-status-team-active border-status-team-active/20",
  closed: "bg-status-closed-bg text-status-closed border-status-closed/20",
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
};

export const LIFECYCLE_LABELS = { lead: "Interessent", member: "Mitglied" } as const;

export const MEMBERSHIP_LABELS: Record<MembershipStatus, string> = {
  not_sent: "Link nicht gesendet",
  sent: "Link gesendet",
  completed: "Anmeldung abgeschlossen",
  unknown: "Status unbekannt",
};

export const MEMBERSHIP_STYLES: Record<MembershipStatus, string> = {
  not_sent: "bg-muted text-muted-foreground border-border",
  sent: "bg-status-team-active-bg text-status-team-active border-status-team-active/20",
  completed: "bg-status-ai-bg text-status-ai border-status-ai/20",
  unknown: "bg-status-team-required-bg text-status-team-required border-status-team-required/25",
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
