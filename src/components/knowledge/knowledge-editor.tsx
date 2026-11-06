"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/time";
import { updateKnowledge } from "@/server/actions/knowledge";

/** Pause nach dem Tippen, bevor automatisch gespeichert wird */
const AUTOSAVE_MS = 1200;

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Eine Frage des Fragebogens. Speichert automatisch (kurz nach dem Tippen und beim Verlassen des Feldes)
 * und zeigt dezent „Gespeichert“ – keine einzelnen Speichern-Knöpfe mehr.
 */
export function KnowledgeEditor({
  itemKey,
  title,
  initial,
  updatedAt,
  canEdit,
  question,
  example,
}: {
  itemKey: string;
  title: string;
  initial: string;
  updatedAt: string;
  canEdit: boolean;
  /** Verständliche Frage statt Thema (Fragebogen „Über deinen Betrieb“) */
  question?: string;
  example?: string;
}) {
  const [value, setValue] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState(updatedAt);
  const saved = useRef(initial);
  const latest = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const id = `knowledge-${itemKey}`;

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const content = latest.current;
    if (content === saved.current) return;
    const mine = ++seq.current;
    setState("saving");
    const r = await updateKnowledge({ key: itemKey, content });
    // Nur die jüngste Speicherung bestimmt die Anzeige
    if (mine !== seq.current) return;
    if (r.ok) {
      saved.current = content;
      setSavedAt(new Date().toISOString());
      setError(null);
      setState(latest.current === content ? "saved" : "idle");
    } else {
      setError(r.error);
      setState("error");
    }
  }, [itemKey]);

  const onChange = (next: string) => {
    setValue(next);
    latest.current = next;
    setState("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  };

  // Ungespeicherte Änderung beim Verlassen der Seite: Browser fragt nach
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const status =
    state === "saving" ? (
      <span className="inline-flex items-center gap-1">
        <LoaderCircle className="size-3 animate-spin" aria-hidden /> Wird gespeichert …
      </span>
    ) : state === "saved" ? (
      <span className="inline-flex items-center gap-1 text-status-ai">
        <Check className="size-3" aria-hidden /> Gespeichert
      </span>
    ) : state === "error" ? (
      <span className="text-destructive">
        Nicht gespeichert: {error}{" "}
        <button type="button" className="underline" onClick={() => void save()}>
          Erneut versuchen
        </button>
      </span>
    ) : null;

  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby={`${id}-title`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`${id}-title`} className="font-semibold">
          <label htmlFor={id}>{question ?? title}</label>
        </h2>
        {!question && <span className="text-xs text-muted-foreground">zuletzt geändert {formatDateTime(savedAt)}</span>}
      </div>
      <Textarea
        id={id}
        className="mt-2 min-h-24"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => void save()}
        readOnly={!canEdit}
        maxLength={4000}
        placeholder={example ? `Beispiel: ${example}` : undefined}
        aria-describedby={`${id}-hint`}
      />
      <div className="mt-2 flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <p id={`${id}-hint`}>
          {question
            ? value.trim()
              ? `Stand ${formatDateTime(savedAt)} · gilt ab der nächsten Antwort`
              : "Noch leer – deine Assistentin sagt dann „weiß ich nicht“."
            : `${value.length}/4000 · Die Assistentin verwendet ausschließlich diesen Text.`}
        </p>
        {canEdit && (
          <p role="status" aria-live="polite">
            {status}
          </p>
        )}
      </div>
    </section>
  );
}
