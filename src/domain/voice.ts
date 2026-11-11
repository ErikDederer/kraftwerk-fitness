/**
 * Betriebsspezifische Stimme der Assistenz. Alle festen Kundentexte entstehen hier –
 * abhängig von Name des Betriebs, Name der Assistenz und Anrede (du/Sie).
 */
export type AddressForm = "du" | "sie";

export type BusinessVoice = {
  businessName: string;
  assistantName: string;
  addressForm: AddressForm;
};

export const DEFAULT_ASSISTANT_NAME = "Tresa";

export function disclosure(v: BusinessVoice): string {
  return `Hallo, ich bin ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}.`;
}

export type CustomerTexts = {
  optOutConfirmation: string;
  healthReply: string;
  assistantOff: string;
  failure: string;
  handoff: string;
  consentQuestion: string;
  consentConfirmed: string;
  consentDeclined: string;
  consentNotPossible: string;
  membershipLink: (url: string) => string;
  bookingLink: (url: string) => string;
  membershipStatus: Record<"completed" | "sent" | "unknown" | "not_sent", string>;
  reminder: string;
  /** Erinnerung vor einer Buchung; `what` = Leistung und Zeitpunkt, z. B. „Probetraining, Freitag, 13. November, 17:00 Uhr (Jonas)“ */
  bookingReminder: (what: string) => string;
  /** Angebot von der Warteliste; `what` = Leistung, Zeitpunkt und Ressource */
  waitlistOffer: (what: string, holdHours: number) => string;
};

const DU = (v: BusinessVoice): CustomerTexts => ({
  optOutConfirmation:
    "Alles klar – wir senden dir keine weiteren Nachrichten von uns aus. Wenn du uns schreibst, antworten wir natürlich gern.",
  healthReply:
    "Danke, dass du das teilst. Zu gesundheitlichen Fragen kann ich keine Empfehlung geben – bitte sprich das mit deiner Ärztin oder deinem Arzt ab. Soll ich dich mit unserem Team verbinden?",
  assistantOff: "Danke für deine Nachricht! Unser Team meldet sich hier im Chat bei dir.",
  failure: "Entschuldige, ich konnte deine Nachricht gerade nicht verarbeiten. Ich gebe sie an unser Team weiter.",
  handoff:
    "Ich gebe dein Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei dir – in der Regel während unserer Öffnungszeiten.",
  consentQuestion:
    "Darf ich dich in 24 Stunden einmal kurz daran erinnern? Antworte einfach mit „Ja“ oder „Nein“. (Es bleibt bei dieser einen Erinnerung.)",
  consentConfirmed:
    "Alles klar, ich melde mich einmal in 24 Stunden. Du kannst jederzeit „Stopp“ schreiben, dann bleibt es bei keiner Nachricht.",
  consentDeclined: "Kein Problem – ich melde mich nicht von selbst. Bei Fragen schreib einfach hier.",
  consentNotPossible: "Danke! Eine Erinnerung ist in deinem Fall nicht vorgesehen. Bei Fragen schreib einfach hier.",
  membershipLink: (url) =>
    `Hier ist dein persönlicher Link zur Online-Anmeldung:\n${url}\nDer Vertrag wird direkt beim Anmeldeanbieter abgeschlossen.`,
  bookingLink: (url) => `Hier kannst du direkt online buchen – du siehst alle freien Zeiten:\n${url}`,
  membershipStatus: {
    completed: "Laut unserem System ist deine Online-Anmeldung abgeschlossen. Willkommen bei uns!",
    sent: "Der Anmeldelink wurde dir geschickt. Eine Bestätigung über einen Abschluss liegt uns bisher nicht vor – falls du schon fertig bist, kann die Rückmeldung etwas dauern.",
    unknown: "Den aktuellen Stand deiner Anmeldung kann ich gerade nicht verlässlich sehen. Unser Team prüft das gern für dich.",
    not_sent: "Du hast von uns noch keinen Anmeldelink erhalten. Soll ich ihn dir schicken?",
  },
  reminder: `Hallo, hier ist noch einmal ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Du hattest dir gestern den Link zur Online-Anmeldung schicken lassen. Falls du dazu Fragen hast, antworte einfach hier. Dies ist die einzige Erinnerung – mit „Stopp“ erhältst du keine weiteren Nachrichten.`,
  bookingReminder: (what) =>
    `Hallo, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Kurze Erinnerung: ${what}. Wir freuen uns auf dich! Passt es doch nicht? Antworte einfach hier – ich verschiebe oder sage für dich ab.`,
  waitlistOffer: (what, holdHours) =>
    `Hallo, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Gute Nachricht von der Warteliste – es ist etwas frei geworden: ${what}. Soll ich das für dich buchen? Antworte einfach mit „Ja“. Der Platz ist ${holdHours} Stunden für dich reserviert.`,
});

const SIE = (v: BusinessVoice): CustomerTexts => ({
  optOutConfirmation:
    "Alles klar – wir senden Ihnen keine weiteren Nachrichten von uns aus. Wenn Sie uns schreiben, antworten wir natürlich gern.",
  healthReply:
    "Danke, dass Sie das teilen. Zu gesundheitlichen Fragen kann ich keine Empfehlung geben – bitte sprechen Sie das mit Ihrer Ärztin oder Ihrem Arzt ab. Soll ich Sie mit unserem Team verbinden?",
  assistantOff: "Danke für Ihre Nachricht! Unser Team meldet sich hier im Chat bei Ihnen.",
  failure: "Entschuldigung, ich konnte Ihre Nachricht gerade nicht verarbeiten. Ich gebe sie an unser Team weiter.",
  handoff:
    "Ich gebe Ihr Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei Ihnen – in der Regel während unserer Öffnungszeiten.",
  consentQuestion:
    "Darf ich Sie in 24 Stunden einmal kurz daran erinnern? Antworten Sie einfach mit „Ja“ oder „Nein“. (Es bleibt bei dieser einen Erinnerung.)",
  consentConfirmed:
    "Alles klar, ich melde mich einmal in 24 Stunden. Sie können jederzeit „Stopp“ schreiben, dann bleibt es bei keiner Nachricht.",
  consentDeclined: "Kein Problem – ich melde mich nicht von selbst. Bei Fragen schreiben Sie einfach hier.",
  consentNotPossible: "Danke! Eine Erinnerung ist in Ihrem Fall nicht vorgesehen. Bei Fragen schreiben Sie einfach hier.",
  membershipLink: (url) =>
    `Hier ist Ihr persönlicher Link zur Online-Anmeldung:\n${url}\nDer Vertrag wird direkt beim Anmeldeanbieter abgeschlossen.`,
  bookingLink: (url) => `Hier können Sie direkt online buchen – Sie sehen alle freien Zeiten:\n${url}`,
  membershipStatus: {
    completed: "Laut unserem System ist Ihre Online-Anmeldung abgeschlossen. Willkommen bei uns!",
    sent: "Der Anmeldelink wurde Ihnen geschickt. Eine Bestätigung über einen Abschluss liegt uns bisher nicht vor – falls Sie schon fertig sind, kann die Rückmeldung etwas dauern.",
    unknown: "Den aktuellen Stand Ihrer Anmeldung kann ich gerade nicht verlässlich sehen. Unser Team prüft das gern für Sie.",
    not_sent: "Sie haben von uns noch keinen Anmeldelink erhalten. Soll ich ihn Ihnen schicken?",
  },
  reminder: `Guten Tag, hier ist noch einmal ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Sie hatten sich gestern den Link zur Online-Anmeldung schicken lassen. Falls Sie dazu Fragen haben, antworten Sie einfach hier. Dies ist die einzige Erinnerung – mit „Stopp“ erhalten Sie keine weiteren Nachrichten.`,
  bookingReminder: (what) =>
    `Guten Tag, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Kurze Erinnerung: ${what}. Wir freuen uns auf Sie! Passt es doch nicht? Antworten Sie einfach hier – ich verschiebe oder sage für Sie ab.`,
  waitlistOffer: (what, holdHours) =>
    `Guten Tag, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Gute Nachricht von der Warteliste – es ist etwas frei geworden: ${what}. Soll ich das für Sie buchen? Antworten Sie einfach mit „Ja“. Der Platz ist ${holdHours} Stunden für Sie reserviert.`,
});

export function customerTexts(v: BusinessVoice): CustomerTexts {
  return v.addressForm === "sie" ? SIE(v) : DU(v);
}

/** Liest die Stimme defensiv aus einer Betriebszeile. */
export function voiceFromBusiness(row: {
  name?: string | null;
  assistant_name?: string | null;
  address_form?: string | null;
} | null | undefined): BusinessVoice {
  return {
    businessName: row?.name?.trim() || "uns",
    assistantName: row?.assistant_name?.trim() || DEFAULT_ASSISTANT_NAME,
    addressForm: row?.address_form === "sie" ? "sie" : "du",
  };
}
