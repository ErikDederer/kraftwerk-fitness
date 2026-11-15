"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setNewPassword, type NewPasswordState } from "@/server/auth/password-reset";

export function NewPasswordForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState<NewPasswordState, FormData>(setNewPassword, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      {/* Für Passwort-Manager: zu welchem Konto das neue Passwort gehört */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="space-y-1.5">
        <Label htmlFor="password">Neues Passwort</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required aria-describedby="password-hint" />
        <p id="password-hint" className="text-xs text-muted-foreground">
          Mindestens 12 Zeichen. Am besten ein Satz oder ein Passwort aus deinem Passwort-Manager.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirm">Neues Passwort wiederholen</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Passwort speichern
      </Button>
    </form>
  );
}
