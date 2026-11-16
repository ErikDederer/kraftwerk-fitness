/**
 * Öffentliche Branchen-Landingpages. Inhalte kommen aus branch_packages.landing – hier steht nur,
 * WELCHE Unterseiten es gibt (für Routing, Proxy-Freigabe und Sitemap) und was für alle gilt (FAQ).
 * Ein DB-Test stellt sicher, dass jede Unterseite genau ein Paket mit Inhalt hat.
 */
export const LANDING_SLUGS = [
  "fitness",
  "beauty",
  "tattoo",
  "massage",
  "werkstatt",
  "fahrschule",
  "hotel",
  "ferienwohnung",
  "autovermietung",
  "verleih",
  "restaurant",
  "escape-room",
  "handwerk",
  "reinigung",
] as const;
export type LandingSlug = (typeof LANDING_SLUGS)[number];

export function isLandingSlug(v: string): v is LandingSlug {
  return (LANDING_SLUGS as readonly string[]).includes(v);
}

export type Faq = { q: string; a: string };

/** Fragen, die vor dem Kauf fast immer kommen. `{customers}` und `{bookings}` kommen aus dem Wörterbuch der Branche. */
const FAQ_TEMPLATE: Faq[] = [
  {
    q: "Merken {customers}, dass sie mit einer KI schreiben?",
    a: "Ja – und das ist gewollt. Die Assistentin stellt sich in der ersten Nachricht als KI vor. Sie antwortet nur mit dem, was du hinterlegt hast, und übergibt an dein Team, sobald sie etwas nicht sicher weiß.",
  },
  {
    q: "Brauche ich Technikwissen?",
    a: "Nein. Du wählst deine Branche, beantwortest ein paar Fragen zu deinem Betrieb und verbindest WhatsApp, Instagram oder den Website-Chat per Klick. Die meisten sind nach etwa 15 Minuten startklar.",
  },
  {
    q: "Was kostet WhatsApp zusätzlich?",
    a: "Schreiben dich {customers} zuerst an, sind die Antworten in der Regel kostenlos – Meta berechnet vor allem Nachrichten, die du von dir aus verschickst. Dafür ist in jedem Tarif ein Nutzungsbudget enthalten; Antworten an {customers} werden nie gestoppt.",
  },
  {
    q: "Kann ich meine bisherige Buchungssoftware behalten?",
    a: "Ja. Trag einfach deinen Buchungslink ein: Die Assistentin beantwortet Fragen und schickt für {bookings} den Link. Ohne eigene Software bucht sie direkt in den Tresen-Kalender.",
  },
  {
    q: "Was passiert bei Beschwerden, Zahlungen oder heiklen Themen?",
    a: "Die Assistentin übergibt an dein Team und schweigt, sobald jemand übernimmt. Zu Gesundheit gibt sie keine Empfehlung; solche Nachrichten gehen gar nicht erst an ein Sprachmodell.",
  },
  {
    q: "Wie steht es um den Datenschutz?",
    a: "Daten in der EU (Frankfurt) gespeichert, Abmeldung jederzeit mit einem Wort, Export und Löschung je Kontakt. Werbung gibt es nur mit dokumentierter Einwilligung und höchstens eine Nachricht pro Person und Quartal.",
  },
  {
    q: "Welche KI-Anbieter und welche Dienste von Meta sind beteiligt?",
    a: "Die Texte der Antworten erzeugen Sprachmodelle von Anthropic und OpenAI; WhatsApp, Instagram und Messenger laufen über Meta. Diese Anbieter können Daten auch in den USA verarbeiten – abgesichert über die EU-Standardvertragsklauseln (und, soweit zertifiziert, das EU-US Data Privacy Framework). Die Sprachmodelle bekommen nur, was für die Antwort nötig ist, und nutzen es nicht zum Training. Die vollständige Liste steht unter Unterauftragsverarbeiter.",
  },
  {
    q: "Kann ich jederzeit kündigen?",
    a: "Ja, monatlich. Die ersten 14 Tage sind kostenlos – ohne Zahlungsdaten.",
  },
];

export function faqFor(v: { customer_plural: string; booking_plural: string }): Faq[] {
  const fill = (s: string) => s.replaceAll("{customers}", v.customer_plural).replaceAll("{bookings}", v.booking_plural);
  return FAQ_TEMPLATE.map((f) => ({ q: fill(f.q), a: fill(f.a) }));
}

/** Rechenbeispiel „Ersparnis“: Arbeitszeit, die die Assistentin im Monat übernimmt. */
export function savingsExample(messagesPerMonth: number, minutesPerReply = 3, hourlyRateEur = 18) {
  const hours = (messagesPerMonth * minutesPerReply) / 60;
  return { hours: Math.round(hours * 10) / 10, eur: Math.round(hours * hourlyRateEur) };
}
