"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateContactNotes } from "@/server/actions/inbox";

export function NotesEditor({ contactId, initial }: { contactId: string; initial: string }) {
  const [notes, setNotes] = useState(initial);
  const [pending, start] = useTransition();
  const dirty = notes !== initial;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`notes-${contactId}`}>Notizen</Label>
      <Textarea
        id={`notes-${contactId}`}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Interne Notiz (keine Gesundheitsdaten)"
      />
      <Button
        size="sm"
        variant="outline"
        disabled={!dirty || pending}
        onClick={() =>
          start(async () => {
            const r = await updateContactNotes({ contactId, notes });
            if (r.ok) toast.success("Notiz gespeichert.");
            else toast.error(r.error);
          })
        }
      >
        Notiz speichern
      </Button>
    </div>
  );
}
