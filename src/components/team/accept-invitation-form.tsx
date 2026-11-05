"use client";

import Link from "next/link";
import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { acceptInvitation, type AcceptState } from "@/server/actions/team";

export function AcceptInvitationForm({ token, loggedIn }: { token: string; loggedIn: boolean }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInvitation, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <div className="space-y-1.5">
        <Label htmlFor="displayName">Dein Name (sieht dein Team)</Label>
        <Input id="displayName" name="displayName" autoComplete="name" required minLength={2} maxLength={80} />
      </div>
      {!loggedIn && (
        <div className="space-y-1.5">
          <Label htmlFor="password">Passwort festlegen (mind. 12 Zeichen)</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
        </div>
      )}
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>
            {state.error}
            {state.needsLogin && (
              <>
                {" "}
                <Link href={`/login?next=${encodeURIComponent(`/einladung?token=${token}`)}`} className="underline">
                  Zur Anmeldung
                </Link>
              </>
            )}
          </AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Einladung annehmen
      </Button>
    </form>
  );
}
