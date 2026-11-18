"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeEmail, changePassword, type AccountState } from "@/server/actions/account";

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

/** Eigenes Konto: Passwort und E-Mail ändern – beides nur mit dem aktuellen Passwort. */
export function AccountCard({ email, blocked }: { email: string; blocked: string | null }) {
  const [pwState, pwAction, pwPending] = useActionState<AccountState, FormData>(changePassword, {});
  const [mailState, mailAction, mailPending] = useActionState<AccountState, FormData>(changeEmail, {});
  if (blocked) return <p className="rounded-lg bg-muted p-3 text-sm">{blocked}</p>;
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <form action={pwAction} className="space-y-3" noValidate aria-labelledby="pw-h">
        <h3 id="pw-h" className="text-sm font-semibold">
          Passwort ändern
        </h3>
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">Aktuelles Passwort</Label>
          <Input id="pw-current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-new">Neues Passwort</Label>
          <Input id="pw-new" name="password" type="password" autoComplete="new-password" minLength={12} required aria-describedby="pw-hint" />
          <p id="pw-hint" className="text-xs text-muted-foreground">
            Mindestens 12 Zeichen.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-confirm">Neues Passwort wiederholen</Label>
          <Input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" required />
        </div>
        <Feedback state={pwState} />
        <Button type="submit" disabled={pwPending}>
          {pwPending && <LoaderCircle className="animate-spin" aria-hidden />}
          Passwort ändern
        </Button>
      </form>

      <form action={mailAction} className="space-y-3" noValidate aria-labelledby="mail-h">
        <h3 id="mail-h" className="text-sm font-semibold">
          E-Mail-Adresse ändern
        </h3>
        <p className="text-sm text-muted-foreground">
          Bisher: <span className="font-medium text-foreground">{email}</span>. Wir schicken an beide Adressen einen Link; die neue gilt, sobald beide bestätigt sind.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="mail-new">Neue E-Mail-Adresse</Label>
          <Input id="mail-new" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mail-current">Aktuelles Passwort</Label>
          <Input id="mail-current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <Feedback state={mailState} />
        <Button type="submit" variant="outline" disabled={mailPending}>
          {mailPending && <LoaderCircle className="animate-spin" aria-hidden />}
          Links schicken
        </Button>
      </form>
    </div>
  );
}
