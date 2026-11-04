"use client";

import { useState, useTransition } from "react";
import { Copy, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deliverPendingNow, rotateWebhookToken, saveChatwootLink, setChatwootLinkStatus } from "@/server/actions/channels";

type Initial = { accountId: string; handoffTeamId: string; handoffLabel: string; whatsappInboxId: string; status: "active" | "disabled" } | null;

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ChatwootLinkForm({ initial, webhookBase }: { initial: Initial; webhookBase: string }) {
  const [pending, start] = useTransition();
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);

  const showToken = (token?: string) => {
    if (token) setWebhookUrl(`${webhookBase}${token}`);
  };

  return (
    <div className="space-y-5">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await saveChatwootLink({
              accountId: String(f.get("accountId") ?? ""),
              handoffTeamId: String(f.get("handoffTeamId") ?? ""),
              handoffLabel: String(f.get("handoffLabel") ?? ""),
              botToken: String(f.get("botToken") ?? "") || undefined,
              webhookSecret: String(f.get("webhookSecret") ?? "") || undefined,
              whatsappInboxId: String(f.get("whatsappInboxId") ?? ""),
              apiToken: String(f.get("apiToken") ?? "") || undefined,
            });
            if (!r.ok) return void toast.error(r.error);
            toast.success("Verbindung gespeichert.");
            showToken(r.data?.webhookToken);
          });
        }}
      >
        <Field id="accountId" label="Inbox-Account-ID" hint="Zahl aus der Inbox-URL (…/app/accounts/<ID>/…).">
          <Input id="accountId" name="accountId" inputMode="numeric" required defaultValue={initial?.accountId} />
        </Field>
        <Field id="handoffTeamId" label="Team-ID für Übergaben (optional)" hint="Übergaben werden diesem Team zugewiesen.">
          <Input id="handoffTeamId" name="handoffTeamId" inputMode="numeric" defaultValue={initial?.handoffTeamId} />
        </Field>
        <Field id="handoffLabel" label="Label für Übergaben">
          <Input id="handoffLabel" name="handoffLabel" required defaultValue={initial?.handoffLabel ?? "team-erforderlich"} />
        </Field>
        <Field
          id="botToken"
          label={initial ? "Neuer Bot-Token (leer = unverändert)" : "Bot-Token"}
          hint="Zugriffstoken des Agent Bots. Wird verschlüsselt gespeichert und nie wieder angezeigt."
        >
          <Input id="botToken" name="botToken" type="password" autoComplete="off" />
        </Field>
        <Field
          id="webhookSecret"
          label={initial ? "Neues Webhook-Secret (leer = unverändert)" : "Webhook-Secret (optional)"}
          hint="Wenn gesetzt, werden nur signierte Webhooks angenommen (X-Chatwoot-Signature)."
        >
          <Input id="webhookSecret" name="webhookSecret" type="password" autoComplete="off" />
        </Field>
        <Field id="whatsappInboxId" label="WhatsApp-Inbox-ID (für Kampagnen)" hint="Inbox, über die Vorlagen versendet werden.">
          <Input id="whatsappInboxId" name="whatsappInboxId" inputMode="numeric" defaultValue={initial?.whatsappInboxId} />
        </Field>
        <Field
          id="apiToken"
          label={initial ? "Neuer API-Token für Kampagnen (leer = unverändert)" : "API-Token für Kampagnen (optional)"}
          hint="Zugriffstoken eines Inbox-Nutzers (Profil → Zugriffstoken); nötig, um neue Gespräche mit Vorlagen zu beginnen."
        >
          <Input id="apiToken" name="apiToken" type="password" autoComplete="off" />
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {initial ? "Änderungen speichern" : "Verbinden"}
          </Button>
        </div>
      </form>

      {webhookUrl && (
        <div role="status" className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          <p className="font-medium">Webhook-URL für den Agent Bot (wird nur jetzt angezeigt):</p>
          <code className="block break-all rounded bg-card p-2 text-xs">{webhookUrl}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigator.clipboard.writeText(webhookUrl).then(() => toast.success("Kopiert."))}
          >
            <Copy aria-hidden /> Kopieren
          </Button>
        </div>
      )}

      {initial && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await rotateWebhookToken();
                if (!r.ok) return void toast.error(r.error);
                toast.success("Neue Webhook-URL erzeugt – bitte im Agent Bot eintragen.");
                showToken(r.data?.webhookToken);
              })
            }
          >
            <RefreshCw aria-hidden /> Webhook-URL neu erzeugen
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await deliverPendingNow();
                if (!r.ok) return void toast.error(r.error);
                toast.success(`Zugestellt: ${r.data?.sent ?? 0}, fehlgeschlagen: ${r.data?.failed ?? 0}`);
              })
            }
          >
            <Send aria-hidden /> Ausstehende jetzt zustellen
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const next = initial.status === "active" ? "disabled" : "active";
                const r = await setChatwootLinkStatus(next);
                if (!r.ok) return void toast.error(r.error);
                toast.success(next === "active" ? "Verbindung aktiviert." : "Verbindung pausiert.");
              })
            }
          >
            {initial.status === "active" ? "Verbindung pausieren" : "Verbindung aktivieren"}
          </Button>
        </div>
      )}
    </div>
  );
}
