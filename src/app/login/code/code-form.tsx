"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { logout } from "@/server/auth/actions";
import { verifyMfaLogin, type MfaLoginState } from "@/server/auth/mfa";

export function CodeForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<MfaLoginState, FormData>(verifyMfaLogin, {});
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4" noValidate>
        {next && <input type="hidden" name="next" value={next} />}
        <div className="space-y-1.5">
          <Label htmlFor="code">Code</Label>
          <Input id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" autoFocus required className="text-center text-lg tracking-[0.4em]" />
        </div>
        {state.error && (
          <Alert variant="destructive" aria-live="assertive">
            <AlertDescription>{state.error}</AlertDescription>
          </Alert>
        )}
        <Button type="submit" className="h-10 w-full" disabled={pending}>
          {pending && <LoaderCircle className="animate-spin" aria-hidden />}
          Bestätigen
        </Button>
      </form>
      <form action={logout}>
        <Button type="submit" variant="ghost" size="sm" className="w-full text-muted-foreground">
          Abbrechen und abmelden
        </Button>
      </form>
    </div>
  );
}
