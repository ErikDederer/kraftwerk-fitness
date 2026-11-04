"use client";

import { useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/time";
import { updateKnowledge } from "@/server/actions/knowledge";

export function KnowledgeEditor({
  itemKey,
  title,
  initial,
  updatedAt,
  canEdit,
}: {
  itemKey: string;
  title: string;
  initial: string;
  updatedAt: string;
  canEdit: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  const id = `knowledge-${itemKey}`;
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby={`${id}-title`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`${id}-title`} className="font-semibold">
          <label htmlFor={id}>{title}</label>
        </h2>
        <span className="text-xs text-muted-foreground">zuletzt geändert {formatDateTime(updatedAt)}</span>
      </div>
      <Textarea
        id={id}
        className="mt-2 min-h-28"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        readOnly={!canEdit}
        maxLength={4000}
        aria-describedby={`${id}-hint`}
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {value.length}/4000 · Die Assistenz verwendet ausschließlich diesen Text.
        </p>
        {canEdit && (
          <Button
            size="sm"
            disabled={pending || value === saved}
            onClick={() =>
              start(async () => {
                const r = await updateKnowledge({ key: itemKey, content: value });
                if (r.ok) {
                  setSaved(value);
                  toast.success(`„${title}“ gespeichert – gilt ab der nächsten Antwort.`);
                } else toast.error(r.error);
              })
            }
          >
            {pending && <LoaderCircle className="animate-spin" aria-hidden />}
            Speichern
          </Button>
        )}
      </div>
    </section>
  );
}
