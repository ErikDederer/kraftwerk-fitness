"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { TurnstileWidget } from "@/components/onboarding/turnstile-widget";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, type ResetRequestState } from "@/server/auth/password-reset";

export function ResetRequestForm({ turnstileSiteKey, nonce }: { turnstileSiteKey?: string; nonce?: string }) {
  const [state, action, pending] = useActionState<ResetRequestState, FormData>(requestPasswordReset, {});
  if (state.sent) {
    return (
      <p role="status" className="rounded-lg bg-muted p-3 text-sm">
        Wenn zu dieser Adresse ein Konto gehört, ist eine E-Mail mit einem Link unterwegs. Der Link gilt eine Stunde. Schau auch im Spam-Ordner nach.
      </p>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">E-Mail</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </div>
      {turnstileSiteKey && <TurnstileWidget siteKey={turnstileSiteKey} nonce={nonce} action="reset" />}
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Link schicken
      </Button>
    </form>
  );
}
