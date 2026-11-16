"use client";

import { useActionState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cancelDeletion, requestDeletion, type AccountState } from "@/server/actions/account";

function Feedback({ state }: { state: AccountState }) {
  if (state.error)
    return (
      <Alert variant="destructive" aria-live="assertive">
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    );
  if (state.ok)
    return (
      <p role="status" className="rounded-lg border bg-status-ai-bg p-3 text-sm">
        {state.ok}
      </p>
    );
  return null;
}

/** Daten & Konto (nur Inhaber·in): alles herunterladen, Betrieb löschen (30 Tage Frist) oder die Löschung zurücknehmen. */
export function DataCard({ businessName, pendingUntil, blocked }: { businessName: string; pendingUntil: string | null; blocked: string | null }) {
  const [delState, delAction, delPending] = useActionState<AccountState, FormData>(requestDeletion, {});
  const [cancelState, cancelAction, cancelPending] = useActionState<AccountState, FormData>(cancelDeletion, {});
  if (blocked) return <p className="rounded-lg bg-muted p-3 text-sm">{blocked}</p>;
  return (
    <div className="space-y-8">
      <section aria-labelledby="export-h" className="space-y-2">
        <h3 id="export-h" className="text-sm font-semibold">
          Alle Daten herunterladen
        </h3>
        <p className="text-sm text-muted-foreground">
          Ein ZIP mit Kontakten, Gesprächen und Nachrichten, Buchungen, Anfragen, Einwilligungen, Warteliste und Anzahlungen – je als CSV (für Excel) und JSON.
        </p>
        <Button asChild variant="outline">
          {/* Download über eine eigene Route (ZIP), kein Seitenwechsel */}
          <a href="/api/export" download>
            <Download aria-hidden /> Export herunterladen
          </a>
        </Button>
      </section>

      <section aria-labelledby="delete-h" className="space-y-3 border-t pt-6">
        <h3 id="delete-h" className="text-sm font-semibold">
          Betrieb löschen
        </h3>
        {pendingUntil && cancelState.error && <Feedback state={cancelState} />}
        {pendingUntil ? (
          <form action={cancelAction} className="space-y-3">
            <p role="status" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
              Die Löschung ist beauftragt. Am <strong>{pendingUntil}</strong> löschen wir {businessName} mit allen Daten endgültig. Bis dahin kannst du sie zurücknehmen.
            </p>
            <Button type="submit" disabled={cancelPending}>
              {cancelPending && <LoaderCircle className="animate-spin" aria-hidden />}
              Löschung zurücknehmen
            </Button>
          </form>
        ) : (
          <form action={delAction} className="space-y-3" noValidate>
            {/* Rückmeldung nach dem Zurücknehmen bleibt sichtbar, auch wenn die Seite neu gerendert wird */}
            <Feedback state={cancelState} />
            <p className="text-sm text-muted-foreground">
              Nach 30 Tagen löschen wir den Betrieb mit allen Kontakten, Gesprächen, Buchungen, Anfragen und Einwilligungen endgültig. Dein Abo endet zum Ende des bezahlten Zeitraums.
              Gehört zu deinem Konto dann kein Betrieb mehr, löschen wir auch deine Anmeldung. Bis dahin kannst du die Löschung zurücknehmen.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="del-name">
                Zur Bestätigung den Namen des Betriebs eingeben: <span className="font-medium">{businessName}</span>
              </Label>
              <Input id="del-name" name="confirmName" autoComplete="off" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="del-current">Dein Passwort</Label>
              <Input id="del-current" name="current" type="password" autoComplete="current-password" required />
            </div>
            <Feedback state={delState} />
            <Button type="submit" variant="destructive" disabled={delPending}>
              {delPending && <LoaderCircle className="animate-spin" aria-hidden />}
              Betrieb löschen
            </Button>
          </form>
        )}
      </section>
    </div>
  );
}
