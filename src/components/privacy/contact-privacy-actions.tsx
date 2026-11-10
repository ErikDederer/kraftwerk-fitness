"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Download, LoaderCircle, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { anonymizeContact, exportContact } from "@/server/actions/privacy";

export function ContactPrivacyActions({ contactId, name, anonymized }: { contactId: string; name: string; anonymized: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");

  const download = () =>
    start(async () => {
      const r = await exportContact(contactId);
      if (!r.ok) return void toast.error(r.error);
      const blob = new Blob([r.data!.json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.data!.filename;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Export erstellt (Vorgang protokolliert).");
    });

  return (
    <div className="flex justify-end gap-1 whitespace-nowrap">
      <Button size="xs" variant="outline" onClick={download} disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Download aria-hidden />} Export
      </Button>
      {!anonymized && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="xs" variant="destructive">
              <UserX aria-hidden /> Anonymisieren
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Kontakt anonymisieren?</DialogTitle>
              <DialogDescription>
                Name, Telefonnummer, Notizen und alle Nachrichteninhalte werden unwiderruflich entfernt, künftige Buchungen
                abgesagt und Erinnerungen storniert. Anonyme Zähler bleiben erhalten. Sicherungskopien werden regelmäßig überschrieben; bei einer Wiederherstellung wird die Anonymisierung erneut angewendet.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor={`confirm-${contactId}`}>Zur Bestätigung „{name}“ eingeben</Label>
              <Input id={`confirm-${contactId}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </div>
            <DialogFooter>
              <Button
                variant="destructive"
                disabled={pending || confirm.trim() !== name}
                onClick={() =>
                  start(async () => {
                    const r = await anonymizeContact({ contactId, confirmName: confirm });
                    if (r.ok) {
                      toast.success("Kontakt anonymisiert.");
                      setOpen(false);
                      router.refresh();
                    } else toast.error(r.error);
                  })
                }
              >
                Endgültig anonymisieren
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
