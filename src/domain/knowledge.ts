/** Fragebogen „Über dein Studio“: eine verständliche Frage und ein Beispiel je Wissensthema. */
export const BUSINESS_QUESTIONS: { key: string; question: string; example: string }[] = [
  { key: "opening_hours", question: "Wann hast du geöffnet?", example: "Mo–Fr 6–23 Uhr, Sa und So 8–20 Uhr. An Feiertagen 9–18 Uhr." },
  { key: "pricing", question: "Was kostet eine Mitgliedschaft?", example: "Flex 39,90 € im Monat, monatlich kündbar. Basic 29,90 € bei 12 Monaten. Startgebühr 19 €." },
  { key: "address", question: "Wo finden dich Kund·innen?", example: "Hauptstraße 12, 12345 Musterstadt. Parkplätze im Hof, Bus 7 bis „Markt“." },
  { key: "what_to_bring", question: "Was sollen Neue mitbringen?", example: "Sportkleidung, saubere Hallenschuhe, ein Handtuch und ein Schloss für den Spind." },
  { key: "booking_rules", question: "Welche Regeln gelten für Termine?", example: "Probetraining einmal pro Person, kostenlos. Absagen bitte bis 2 Stunden vorher." },
  { key: "services", question: "Was bietest du an?", example: "Probetraining (30 Min.), Trainingsberatung, Personal Training, Kurse wie Yoga und Spinning." },
  { key: "handoff_rules", question: "Wann soll dein Team übernehmen?", example: "Bei Kündigung, Zahlungsfragen, Beschwerden und Fragen zur Gesundheit." },
];

export function questionFor(key: string) {
  return BUSINESS_QUESTIONS.find((q) => q.key === key);
}

/** Sortiert Wissensthemen in der Reihenfolge des Fragebogens (unbekannte ans Ende). */
export function sortByQuestionnaire<T extends { key: string }>(items: T[]): T[] {
  const order = (k: string) => {
    const i = BUSINESS_QUESTIONS.findIndex((q) => q.key === k);
    return i === -1 ? BUSINESS_QUESTIONS.length : i;
  };
  return [...items].sort((a, b) => order(a.key) - order(b.key));
}
