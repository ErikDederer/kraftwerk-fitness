"use client";

import { useId, useState } from "react";
import { savingsExample } from "@/domain/landing";

/** Rechenbeispiel: Wie viel Arbeitszeit übernimmt die Assistentin? Annahmen stehen dabei und sind ehrlich klein. */
export function SavingsCalculator() {
  const id = useId();
  const [messages, setMessages] = useState(300);
  const { hours, eur } = savingsExample(messages);
  return (
    <div className="rounded-2xl border bg-card p-6">
      <label htmlFor={id} className="block text-sm font-medium">
        Nachrichten im Monat: <span className="tabular-nums">{messages}</span>
      </label>
      <input
        id={id}
        type="range"
        min={50}
        max={2000}
        step={50}
        value={messages}
        onChange={(e) => setMessages(Number(e.currentTarget.value))}
        className="mt-3 w-full accent-[var(--primary)]"
      />
      <dl className="mt-5 grid grid-cols-2 gap-4" aria-live="polite">
        <div>
          <dt className="text-sm text-muted-foreground">Arbeitszeit, die frei wird</dt>
          <dd className="text-3xl font-bold tabular-nums">{hours.toLocaleString("de-DE")} Std.</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">entspricht etwa</dt>
          <dd className="text-3xl font-bold tabular-nums">{eur.toLocaleString("de-DE")} €</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-muted-foreground">
        Annahme: 3 Minuten je Antwort, 18 € Stundenlohn. Nicht eingerechnet: Buchungen, die sonst nach Feierabend verloren gehen.
      </p>
    </div>
  );
}
