"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCalendarFeed, revokeCalendarFeed } from "@/server/actions/connections";

export type FeedRow = { id: string; resourceName: string | null; createdAt: string; lastUsedAt: string | null };

/**
 * Kalender-Abo (iCal): eine geheime Adresse, die Apple Kalender, Google Kalender oder Outlook abonnieren können.
 * Nur lesen. Die Adresse wird einmal gezeigt; danach lässt sie sich nur noch widerrufen.
 */
export function CalendarFeeds({ feeds, resources, bookingPlural }: { feeds: FeedRow[]; resources: { id: string; name: string }[]; bookingPlural: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [resource, setResource] = useState("");

  return (
    <div className="mt-4 border-t pt-4">
      <h3 className="text-sm font-medium">Kalender-Abo</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Zeig deine {bookingPlural} in deiner Kalender-App an (nur lesen) – ohne dass du ein Konto verbinden musst.
      </p>

      {url && (
        <div className="mt-3 rounded-lg border bg-muted/40 p-3">
          <Label htmlFor="feed-url" className="text-xs">
            Deine Abo-Adresse – jetzt kopieren, sie wird nur dieses eine Mal gezeigt
          </Label>
          <div className="mt-1 flex gap-2">
            <Input id="feed-url" readOnly value={url} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                toast.success("Adresse kopiert.");
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} Kopieren
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            In der Kalender-App „Kalender abonnieren“ wählen und die Adresse einfügen. Wer die Adresse kennt, sieht deine {bookingPlural} – gib sie nicht weiter.
          </p>
        </div>
      )}

      {feeds.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm" aria-label="Kalender-Abos">
          {feeds.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">{f.resourceName ?? `Alle ${bookingPlural}`}</span> · angelegt {f.createdAt}
                {f.lastUsedAt ? ` · zuletzt abgerufen ${f.lastUsedAt}` : " · noch nicht abgerufen"}
              </span>
              <Button
                size="xs"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await revokeCalendarFeed(f.id);
                    if (r.ok) {
                      toast.success("Abo widerrufen. Die Adresse funktioniert nicht mehr.");
                      router.refresh();
                    } else toast.error(r.error);
                  })
                }
              >
                Widerrufen
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await createCalendarFeed(resource || null);
            if (r.ok) {
              setUrl(r.url);
              setCopied(false);
              router.refresh();
            } else toast.error(r.error);
          });
        }}
      >
        {resources.length > 1 && (
          <div className="space-y-1">
            <Label htmlFor="feed-resource" className="text-xs">
              Für
            </Label>
            <select id="feed-resource" value={resource} onChange={(e) => setResource(e.currentTarget.value)} className="h-8 rounded-md border bg-card px-2 text-sm">
              <option value="">Alle</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button size="sm" variant="outline" type="submit" disabled={pending}>
          Kalender-Abo erstellen
        </Button>
      </form>
    </div>
  );
}
