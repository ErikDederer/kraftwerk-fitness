"use client";

import { useActionState, useState, useTransition } from "react";
import { CheckCircle2, ExternalLink, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createStudio, openBillingPortal, setupInbox, startCheckout, type StudioState } from "@/server/actions/onboarding";

type Plan = { code: string; name: string; description: string; price: string; budget: string };

export function StudioStep({ plans }: { plans: Plan[] }) {
  const [state, action, pending] = useActionState<StudioState, FormData>(createStudio, {});
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="studioName">Name des Studios</Label>
          <Input id="studioName" name="studioName" required maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="displayName">Ihr Name</Label>
          <Input id="displayName" name="displayName" required maxLength={80} />
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Tarif (14 Tage testen, danach monatlich kündbar)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {plans.map((p, i) => (
            <label key={p.code} className="flex cursor-pointer gap-3 rounded-xl border p-4 has-checked:border-primary has-checked:bg-primary/5">
              <input type="radio" name="planCode" value={p.code} defaultChecked={i === plans.length - 1} className="mt-1" />
              <span>
                <span className="block font-semibold">
                  {p.name} · {p.price}/Monat
                </span>
                <span className="block text-xs text-muted-foreground">{p.description}</span>
                <span className="block text-xs text-muted-foreground">Inklusive Nutzungsbudget bis {p.budget}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {state.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Studio anlegen
      </Button>
    </form>
  );
}

export function InboxStep({ connected, inboxBase, accountId }: { connected: boolean; inboxBase: string | null; accountId: number | null }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ mode: string; inboxUrl: string | null; ownerInvited: boolean } | null>(null);
  if (connected && !result) {
    return (
      <p className="flex items-center gap-2 text-sm">
        <CheckCircle2 className="size-4 text-primary" aria-hidden /> Team-Inbox ist verbunden.
        {inboxBase && accountId && (
          <a className="inline-flex items-center gap-1 underline" href={`${inboxBase}/app/accounts/${accountId}/settings/inboxes/new`} target="_blank" rel="noopener noreferrer">
            Kanal hinzufügen <ExternalLink className="size-3.5" aria-hidden />
          </a>
        )}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setupInbox();
            if (!r.ok) return void toast.error(r.error);
            if (r.data?.ok) setResult({ mode: r.data.mode, inboxUrl: r.data.inboxUrl, ownerInvited: r.data.ownerInvited });
            toast.success("Team-Inbox eingerichtet.");
          })
        }
      >
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}
        Team-Inbox automatisch einrichten
      </Button>
      {result && (
        <div role="status" className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
          {result.mode === "demo" ? (
            <p>Demo: Die Verbindung wurde simuliert – Antworten werden nicht wirklich versendet.</p>
          ) : (
            <>
              <p>Ihre Team-Inbox ist bereit. {result.ownerInvited ? "Setzen Sie dort über „Passwort vergessen“ Ihr Passwort." : "Ihr Zugang wird vom Support freigeschaltet."}</p>
              {result.inboxUrl && (
                <a className="inline-flex items-center gap-1 underline" href={result.inboxUrl} target="_blank" rel="noopener noreferrer">
                  Kanal hinzufügen (WhatsApp, Instagram, Messenger, Website) <ExternalLink className="size-3.5" aria-hidden />
                </a>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function BillingStep({ status, hasStripe, hasCustomer }: { status: string | null; hasStripe: boolean; hasCustomer: boolean }) {
  const [pending, start] = useTransition();
  const go = (fn: typeof startCheckout) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      if (r.data?.url) window.location.assign(r.data.url);
    });
  if (!hasStripe) {
    return <p className="text-sm text-muted-foreground">Die Online-Zahlung wird gerade eingerichtet. Ihr Testzeitraum läuft weiter – wir melden uns vor Ablauf.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "active" && (
        <Button disabled={pending} onClick={() => go(startCheckout)}>
          Abo abschließen
        </Button>
      )}
      {hasCustomer && (
        <Button variant="outline" disabled={pending} onClick={() => go(openBillingPortal)}>
          Rechnungen & Zahlungsart verwalten
        </Button>
      )}
    </div>
  );
}
