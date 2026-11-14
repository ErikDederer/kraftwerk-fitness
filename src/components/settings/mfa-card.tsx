"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmMfaEnrollment, removeMfa, startMfaEnrollment } from "@/server/auth/mfa";

/** Zwei-Faktor-Anmeldung für das eigene Konto: einrichten in zwei Schritten, ausschalten mit einem Klick. */
export function MfaCard({ enabled, recommended }: { enabled: boolean; recommended: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();

  if (enabled) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm">
          <ShieldCheck className="size-4 text-primary" aria-hidden /> Eingeschaltet – bei der Anmeldung fragen wir nach dem Code aus deiner App.
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await removeMfa();
              if (r.ok) {
                toast.success("Zwei-Faktor-Anmeldung ausgeschaltet.");
                router.refresh();
              } else toast.error(r.error);
            })
          }
        >
          Ausschalten
        </Button>
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Zusätzlich zum Passwort ein Code aus einer Authenticator-App (z. B. Google Authenticator, 1Password). {recommended ? "Für Inhaber·innen empfohlen: Du hast Zugriff auf alle Kundendaten." : ""}
        </p>
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await startMfaEnrollment();
              if (r.ok && r.data) setSetup(r.data);
              else if (!r.ok) toast.error(r.error);
            })
          }
        >
          Zwei-Faktor-Anmeldung einrichten
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await confirmMfaEnrollment(setup.factorId, code);
          if (r.ok) {
            toast.success("Zwei-Faktor-Anmeldung eingeschaltet.");
            setSetup(null);
            setCode("");
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      <p className="text-sm">1. Scanne den Code mit deiner Authenticator-App – oder tippe den Schlüssel ein.</p>
      <div className="flex flex-wrap items-center gap-4">
        {/* QR-Code kommt als SVG-Daten-URL direkt von Supabase Auth */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={setup.qr} alt="QR-Code für die Authenticator-App" width={160} height={160} className="rounded-lg border bg-white p-2" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Schlüssel</p>
          <p className="break-all font-mono text-sm" data-testid="mfa-secret">
            {setup.secret}
          </p>
        </div>
      </div>
      <div>
        <Label htmlFor="mfa-code" className="text-sm">
          2. Gib den 6-stelligen Code aus der App ein
        </Label>
        <div className="mt-1 flex items-center gap-2">
          <Input id="mfa-code" value={code} onChange={(e) => setCode(e.currentTarget.value)} inputMode="numeric" maxLength={6} autoComplete="one-time-code" className="w-32 text-center tracking-[0.3em]" />
          <Button type="submit" size="sm" disabled={pending || code.trim().length !== 6}>
            Einschalten
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setSetup(null)}>
            Abbrechen
          </Button>
        </div>
      </div>
    </form>
  );
}
