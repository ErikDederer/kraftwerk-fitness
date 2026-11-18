"use client";

import { useActionState } from "react";
import { LoaderCircle, MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerAccount, type RegisterState } from "@/server/actions/onboarding";
import { TurnstileWidget } from "./turnstile-widget";

export function RegisterForm({ branch, turnstileSiteKey, nonce }: { branch?: string; turnstileSiteKey?: string; nonce?: string }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(registerAccount, {});
  if (state.confirmEmail) {
    return (
      <Alert role="status">
        <MailCheck aria-hidden />
        <AlertDescription>Fast geschafft! Bitte bestätige deine E-Mail-Adresse über den Link, den wir dir geschickt haben.</AlertDescription>
      </Alert>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      {branch && <input type="hidden" name="branch" value={branch} />}
      <div className="space-y-1.5">
        <Label htmlFor="email">E-Mail</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Passwort (mind. 12 Zeichen)</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
      </div>
      <div aria-hidden className="hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <div className="flex items-start gap-2 text-sm">
        <input id="business" type="checkbox" name="business" className="mt-1 size-4" required />
        <label htmlFor="business">
          Ich handle als Unternehmer (§ 14 BGB). Tresen AI ist nur für Betriebe, nicht für Verbraucher·innen.
        </label>
      </div>
      <div className="flex items-start gap-2 text-sm">
        <input id="terms" type="checkbox" name="terms" className="mt-1 size-4" required />
        <label htmlFor="terms">
          Ich akzeptiere die{" "}
          <a href="/agb" target="_blank" rel="noopener" className="underline">
            AGB
          </a>{" "}
          und habe die{" "}
          <a href="/datenschutzerklaerung" target="_blank" rel="noopener" className="underline">
            Datenschutzhinweise
          </a>{" "}
          gelesen. Auftragsverarbeitung (
          <a href="/avv" target="_blank" rel="noopener" className="underline">
            AVV
          </a>
          ) wird bei Vertragsschluss vereinbart.
        </label>
      </div>
      {turnstileSiteKey && <TurnstileWidget siteKey={turnstileSiteKey} nonce={nonce} action="signup" />}
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Konto anlegen
      </Button>
    </form>
  );
}
