/**
 * Kennzahlen-Berechnungen (rein, unit-getestet).
 */

/** Anteil der Gespräche, die ohne Übergabe an das Team auskamen (0–100, gerundet). */
export function aiResolutionRate(conversations: number, handoffs: number): number | null {
  if (conversations <= 0) return null;
  return Math.round(Math.max(0, Math.min(1, 1 - handoffs / conversations)) * 100);
}

/** Median der Antwortzeit (Sekunden) – je Kundennachricht bis zur nächsten Assistenz-Antwort. */
export function medianResponseSeconds(messages: { role: string; createdAt: string; conversationId: string }[]): number | null {
  const byConv = new Map<string, { role: string; t: number }[]>();
  for (const m of messages) {
    const list = byConv.get(m.conversationId) ?? [];
    list.push({ role: m.role, t: new Date(m.createdAt).getTime() });
    byConv.set(m.conversationId, list);
  }
  const durations: number[] = [];
  for (const list of byConv.values()) {
    list.sort((a, b) => a.t - b.t);
    let pending: number | null = null;
    for (const m of list) {
      if (m.role === "customer" && pending === null) pending = m.t;
      else if (m.role === "assistant" && pending !== null) {
        durations.push((m.t - pending) / 1000);
        pending = null;
      } else if (m.role === "staff") pending = null;
    }
  }
  if (!durations.length) return null;
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  return durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
}

/** Eingesparte Arbeitszeit und Kosten durch Antworten der Assistenz (Annahmen pro Studio). */
export function savings(assistantReplies: number, minutesPerReply: number, hourlyRateEur: number) {
  const hours = (assistantReplies * minutesPerReply) / 60;
  return { hours: Math.round(hours * 10) / 10, eur: Math.round(hours * hourlyRateEur * 100) / 100 };
}

/** Präsentationsmodus: Namen durch neutrale Bezeichnungen ersetzen (stabil je Name). */
export function maskName(name: string, index: number): string {
  void name;
  return `Kontakt ${String.fromCharCode(65 + (index % 26))}`;
}
