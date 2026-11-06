"use client";

import { useState, useTransition } from "react";
import { Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createMcpToken, revokeMcpToken } from "@/server/actions/channels";

type TokenRow = { id: string; name: string; scopes: string[]; createdAt: string; lastUsed: string | null; revoked: boolean };

export function McpTokens({ tokens, endpoint }: { tokens: TokenRow[]; endpoint: string }) {
  const [pending, start] = useTransition();
  const [created, setCreated] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Externe KI-Agenten (z. B. Claude) können über das Model Context Protocol auf die Werkzeuge dieses Betriebs zugreifen:
        <code className="ml-1 break-all rounded bg-muted px-1 text-xs">{endpoint}</code>
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const form = e.currentTarget;
          start(async () => {
            const r = await createMcpToken({ name: String(f.get("name") ?? ""), write: f.get("write") === "on" });
            if (!r.ok) return void toast.error(r.error);
            setCreated(r.data?.token ?? null);
            form.reset();
          });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="mcp-name">Name des Zugangs</Label>
          <Input id="mcp-name" name="name" maxLength={60} required placeholder="z. B. Claude Desktop Inhaber" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="write" /> darf schreiben (antworten, buchen, übergeben)
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          <KeyRound aria-hidden /> Zugang erzeugen
        </Button>
      </form>
      {created && (
        <div role="status" className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          <p className="font-medium">Token (wird nur jetzt angezeigt):</p>
          <code className="block break-all rounded bg-card p-2 text-xs">{created}</code>
          <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(created).then(() => toast.success("Kopiert."))}>
            <Copy aria-hidden /> Kopieren
          </Button>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.name}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {t.scopes.includes("write") ? "lesen + schreiben" : "nur lesen"} · zuletzt genutzt: {t.lastUsed ?? "nie"}
                </span>
              </span>
              {t.revoked ? (
                <span className="text-xs text-muted-foreground">widerrufen</span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await revokeMcpToken(t.id);
                      if (r.ok) toast.success("Zugang widerrufen.");
                      else toast.error(r.error);
                    })
                  }
                >
                  Widerrufen
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
