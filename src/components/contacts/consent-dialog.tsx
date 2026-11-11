"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CONSENT_METHOD_LABELS, CONSENT_METHODS, type ConsentMethod } from "@/domain/labels";
import { cn } from "@/lib/utils";
import { RevokeButton } from "@/components/inbox/revoke-buttons";
import { grantPermission } from "@/server/actions/privacy";

const KIND_TEXT = {
  followup: { title: "Einwilligung für Erinnerungen", what: "eine Erinnerung zur Anmeldung" },
  marketing: { title: "Einwilligung für Werbung", what: "Angebote und Aktionen (z. B. „Kunden zurückholen“)" },
} as const;

/**
 * „Einwilligung erfassen“: Pflichtangabe, wie die Einwilligung erteilt wurde; Zeitpunkt und erfassende Person
 * speichert die Datenbank als Nachweis.
 */
export function ConsentButton({ contactId, kind, name }: { contactId: string; kind: "followup" | "marketing"; name: string }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<ConsentMethod | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const text = KIND_TEXT[kind];

  const save = () => {
    if (!method) return setError("Bitte wähle aus, wie du die Einwilligung erhalten hast.");
    if (method === "other" && !note.trim()) return setError("Beschreib kurz, wie du die Einwilligung erhalten hast.");
    setError(null);
    start(async () => {
      const r = await grantPermission({ contactId, kind, method, note: note.trim() || undefined });
      if (!r.ok) return setError(r.error);
      toast.success("Einwilligung gespeichert.");
      setOpen(false);
      setMethod(null);
      setNote("");
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="xs" variant="ghost" className="mt-1 h-auto px-0 text-xs text-muted-foreground underline-offset-2 hover:underline">
          Einwilligung erfassen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>
            {name} ist einverstanden, {text.what} per Nachricht zu bekommen. Zeitpunkt und dein Name werden als Nachweis gespeichert.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2" aria-describedby={error ? `${id}-error` : undefined}>
          <legend className="mb-1 text-sm font-medium">Wie hast du die Einwilligung erhalten? *</legend>
          {CONSENT_METHODS.map((m) => (
            <label
              key={m}
              className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm", method === m && "border-primary bg-accent/50")}
            >
              <input type="radio" name={`${id}-method`} value={m} checked={method === m} onChange={() => setMethod(m)} className="accent-primary" />
              {CONSENT_METHOD_LABELS[m]}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor={`${id}-note`} className="text-sm font-medium">
            Notiz {method === "other" ? "*" : "(optional)"}
          </label>
          <Input
            id={`${id}-note`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder={method === "other" ? "z. B. per Instagram-Nachricht" : "z. B. Formular vom 3. November"}
          />
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Abbrechen</Button>
          </DialogClose>
          <Button onClick={save} disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" aria-hidden />} Speichern
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Einwilligung erfassen, solange keine besteht – Widerspruch erfassen nur, wenn eine besteht.
 * Ohne Einwilligung gibt es nichts zu widerrufen; es wird ohnehin keine Werbung gesendet.
 */
export function PermissionActions({ contactId, name, kind, status }: { contactId: string; name: string; kind: "followup" | "marketing"; status?: string }) {
  return (
    <span className="flex flex-wrap gap-x-4">
      {status !== "granted" && <ConsentButton contactId={contactId} kind={kind} name={name} />}
      {status === "granted" && <RevokeButton contactId={contactId} kind={kind} label="Widerspruch erfassen" />}
    </span>
  );
}
