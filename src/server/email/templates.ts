/**
 * E-Mail-Texte an Inhaber·innen. Grundsätze: Betreff ohne personenbezogene Inhalte, kurzer Text mit genau
 * einem Link in die App, Klartext immer dabei (HTML ist nur dieselbe Nachricht, lesbar gesetzt).
 */
import type { EmailMessage } from "./mailer";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function layout(title: string, paragraphs: string[], cta: { label: string; url: string }, footer: string): { text: string; html: string } {
  const text = `${title}\n\n${paragraphs.join("\n\n")}\n\n${cta.label}: ${cta.url}\n\n—\n${footer}`;
  const html = `<!doctype html><html lang="de"><body style="margin:0;padding:24px;background:#f6faf7;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#10221a">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dfe8e2;border-radius:12px;padding:24px">
<h1 style="margin:0 0 12px;font-size:18px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${esc(p)}</p>`).join("\n")}
<p style="margin:20px 0 0"><a href="${esc(cta.url)}" style="display:inline-block;background:#157a43;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:15px">${esc(cta.label)}</a></p>
</div>
<p style="max-width:520px;margin:12px auto 0;font-size:12px;color:#4b5f55">${esc(footer)}</p>
</body></html>`;
  return { text, html };
}

const FOOTER = "Diese Nachricht hat Tresen AI automatisch für dich erstellt.";
const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });

export function budgetAlertEmail(input: { to: string[]; businessName: string; threshold: number; spentEur: number; budgetEur: number; marketingAllowed: boolean; baseUrl: string }): EmailMessage {
  const full = input.threshold >= 100;
  const title = full ? `Dein Nutzungsbudget für ${input.businessName} ist aufgebraucht` : `${input.threshold} % deines Nutzungsbudgets sind verbraucht`;
  const paragraphs = [
    `${input.businessName}: ${eur(input.spentEur)} von ${eur(input.budgetEur)} in diesem Monat.`,
    full
      ? input.marketingAllowed
        ? "Du hast „nach Verbrauch“ gewählt: Werbe-Nachrichten laufen weiter, der Mehrverbrauch kommt auf deine nächste Rechnung."
        : "Werbe-Nachrichten sind bis zum Monatsende pausiert. Du kannst das unter Tarif & Budget ändern."
      : "Du musst nichts tun – wir sagen nur rechtzeitig Bescheid.",
    "Antworten an deine Kund·innen laufen in jedem Fall weiter.",
  ];
  return { to: input.to, subject: full ? "Tresen AI: Nutzungsbudget aufgebraucht" : `Tresen AI: ${input.threshold} % des Nutzungsbudgets verbraucht`, ...layout(title, paragraphs, { label: "Tarif & Budget ansehen", url: `${input.baseUrl}/einstellungen#tarif` }, FOOTER) };
}

/** Neue Anfrage: bewusst ohne Namen, Kontaktdaten oder Anliegen – die stehen in der App. */
export function newInquiryEmail(input: { to: string[]; businessName: string; assistantName: string; openCount: number; baseUrl: string }): EmailMessage {
  const paragraphs = [
    `${input.assistantName} hat im Chat eine neue Anfrage für ${input.businessName} aufgenommen.`,
    input.openCount > 1 ? `Insgesamt warten ${input.openCount} Anfragen auf dich.` : "Sie wartet in der App auf dich – mit allen Angaben und dem Gespräch dazu.",
  ];
  return { to: input.to, subject: "Tresen AI: Neue Anfrage", ...layout("Neue Anfrage", paragraphs, { label: "Anfrage ansehen", url: `${input.baseUrl}/termine` }, FOOTER) };
}

export type WeeklyStats = {
  conversations: number;
  assistantReplies: number;
  bookings: number;
  bookingsByAssistant: number;
  inquiries: number;
  openHandoffs: number;
  /** Geschätzte Zeitersparnis: Antworten der Assistentin × Minuten je Antwort (Einstellung des Betriebs) */
  savedMinutes: number;
  savedEur: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Wochenbericht: nur Zahlen – keine Namen, Kontaktdaten oder Inhalte von Kund·innen. */
export function weeklyReportEmail(input: {
  to: string[];
  businessName: string;
  assistantName: string;
  weekLabel: string;
  stats: WeeklyStats;
  bookingPlural: string;
  leadModel: boolean;
  baseUrl: string;
}): EmailMessage {
  const s = input.stats;
  const hours = s.savedMinutes / 60;
  const time = hours >= 1 ? `${hours.toLocaleString("de-DE", { maximumFractionDigits: 1 })} Stunden` : `${Math.round(s.savedMinutes)} Minuten`;
  const paragraphs = [
    `${input.businessName}, ${input.weekLabel}:`,
    `${plural(s.conversations, "Gespräch", "Gespräche")} mit Kund·innen – ${input.assistantName} hat ${plural(s.assistantReplies, "Antwort", "Antworten")} für dich geschrieben.`,
    input.leadModel
      ? `${plural(s.inquiries, "neue Anfrage", "neue Anfragen")} aufgenommen.`
      : `${s.bookings} neue ${input.bookingPlural}, davon ${s.bookingsByAssistant} direkt im Chat gebucht.`,
    s.savedMinutes > 0 ? `Das hat dir etwa ${time} gespart (rund ${eur(s.savedEur)}).` : "",
    s.openHandoffs > 0
      ? `${plural(s.openHandoffs, "Gespräch wartet", "Gespräche warten")} gerade auf dein Team.`
      : "Kein Gespräch wartet auf dein Team.",
  ].filter(Boolean);
  return {
    to: input.to,
    subject: `Tresen AI: Deine Woche (${input.weekLabel})`,
    ...layout("Deine Woche mit Tresen AI", paragraphs, { label: s.openHandoffs > 0 ? "Wartende Gespräche ansehen" : "Zur Übersicht", url: `${input.baseUrl}/${s.openHandoffs > 0 ? "gespraeche" : "start"}` }, `${FOOTER} Den Wochenbericht kannst du unter Einstellungen → Verbindungen abbestellen.`),
  };
}
