"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Code, Copy, ExternalLink, Globe, LoaderCircle, MessageCircle, MessagesSquare, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CHANNEL_CARD, CHANNEL_KEYS, WEBSITE_GUIDES, widgetSnippet, type ChannelKey } from "@/domain/channels";
import { cn } from "@/lib/utils";
import { connectWebsiteChat, disconnectChannelAction, setupInbox, simulateChannelConnection } from "@/server/actions/onboarding";

/** Was beim verbundenen Konto angezeigt wird */
const ACCOUNT_LABEL: Record<ChannelKey, string> = { whatsapp: "Nummer", instagram: "Profil", facebook: "Seite", web: "Website" };

const ICONS: Record<ChannelKey, React.ComponentType<{ className?: string }>> = {
  whatsapp: MessageCircle,
  instagram: Camera,
  facebook: MessagesSquare,
  web: Globe,
};

export type ChannelCardsProps = {
  linked: boolean;
  accountId: number | null;
  connected: ChannelKey[];
  accounts: Partial<Record<ChannelKey, { label: string }>>;
  webWidgetToken: string | null;
  webLive: boolean;
  canAutomate: boolean;
  isDemo: boolean;
  /** Öffentliche Adresse der Team-Inbox (Links für Menschen) */
  inboxUrl: string | null;
  /** Meta-App freigeschaltet (Embedded Signup für WhatsApp bzw. Facebook-Login für Instagram/Messenger) */
  metaReady: { whatsapp: boolean; social: boolean };
  canEdit: boolean;
};

/**
 * Eine Karte je Kanal mit Status und genau einem Knopf. IDs, Tokens und Webhooks sieht die Inhaberin nicht –
 * die legt die automatische Einrichtung an (Einstellungen → Erweitert zeigt sie für den Support).
 */
export function ChannelCards(p: ChannelCardsProps) {
  const router = useRouter();
  const [pending, start] = useTransition();

  // Nach dem Verbinden im neuen Fenster: beim Zurückkommen Status neu laden
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [router]);

  if (!p.linked) {
    return (
      <div className="rounded-lg border p-4 text-sm">
        <p>Deine Team-Inbox wird noch eingerichtet. Danach verbindest du hier deine Kanäle.</p>
        {p.canEdit && (
          <Button
            className="mt-3"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setupInbox();
                if (!r.ok) return void toast.error(r.error);
                toast.success(r.data?.ok && r.data.mode === "demo" ? "Demo: Team-Inbox simuliert eingerichtet." : "Team-Inbox eingerichtet.");
                router.refresh();
              })
            }
          >
            {pending && <LoaderCircle className="animate-spin" aria-hidden />} Jetzt einrichten
          </Button>
        )}
      </div>
    );
  }

  const inboxPage = (channel: ChannelKey) =>
    p.inboxUrl && p.accountId ? `${p.inboxUrl}/app/accounts/${p.accountId}/settings/inboxes/new/${CHANNEL_CARD[channel].chatwootPage}` : null;

  const connectWeb = () =>
    start(async () => {
      const r = await connectWebsiteChat();
      if (!r.ok) return void toast.error(r.error);
      toast.success(p.isDemo ? "Demo: Website-Chat verbunden. Kopiere jetzt den Code." : "Website-Chat verbunden. Kopiere jetzt den Code.");
      router.refresh();
    });

  const simulate = (channel: ChannelKey) =>
    start(async () => {
      const r = await simulateChannelConnection(channel);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Demo: ${CHANNEL_CARD[channel].title} verbunden – es werden keine echten Nachrichten verschickt.`);
      router.refresh();
    });

  return (
    <ul className="grid items-start gap-3 sm:grid-cols-2" aria-label="Kanäle">
      {CHANNEL_KEYS.map((key) => {
        const card = CHANNEL_CARD[key];
        const Icon = ICONS[key];
        const isConnected = p.connected.includes(key);
        // Website-Chat: verbunden, aber noch keine Nachricht angekommen → Code noch nicht eingebaut
        const waitingForCode = key === "web" && isConnected && Boolean(p.webWidgetToken) && !p.webLive;
        const account = isConnected ? p.accounts[key]?.label : undefined;
        const metaOk = key === "whatsapp" ? p.metaReady.whatsapp : p.metaReady.social;
        const link = inboxPage(key);
        let action: React.ReactNode = null;
        if (!p.canEdit) action = null;
        else if (key === "web") {
          action = isConnected && p.webWidgetToken ? null : (
            <Button size="sm" onClick={connectWeb} disabled={pending || (!p.isDemo && !p.canAutomate)}>
              Verbinden
            </Button>
          );
        } else if (isConnected) {
          action = null;
        } else if (p.isDemo) {
          action = (
            <Button size="sm" onClick={() => simulate(key)} disabled={pending}>
              Verbinden
            </Button>
          );
        } else if (metaOk && link) {
          action = (
            <Button size="sm" asChild>
              <a href={link} target="_blank" rel="noopener noreferrer">
                Verbinden <ExternalLink aria-hidden />
              </a>
            </Button>
          );
        }
        const hint =
          !isConnected && !p.isDemo && key !== "web" && !metaOk
            ? `${card.title} schalten wir gerade bei Meta für dich frei – wir melden uns, sobald du verbinden kannst.`
            : !isConnected && !p.isDemo && key === "web" && !p.canAutomate
              ? "Der Website-Chat wird für deinen Betrieb gerade freigeschaltet – wir melden uns."
              : !isConnected && !p.isDemo && key !== "web" && metaOk
                ? "Es öffnet sich deine Team-Inbox. Dort meldest du dich bei Meta an – fertig."
                : null;

        return (
          <li key={key} className="flex flex-col rounded-lg border p-4" aria-label={card.title}>
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
                <Icon className="size-4.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-medium">{card.title}</h3>
                <p className="text-sm text-muted-foreground">{card.text}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-sm",
                  waitingForCode ? "text-status-team-required" : isConnected ? "text-status-ai" : "text-muted-foreground",
                )}
              >
                {waitingForCode ? (
                  <Code className="size-4" aria-hidden />
                ) : isConnected ? (
                  <Check className="size-4" aria-hidden />
                ) : (
                  <span className="size-2 rounded-full bg-border" aria-hidden />
                )}
                {waitingForCode ? "Code noch nicht eingebaut" : isConnected ? "Verbunden" : "Nicht verbunden"}
              </span>
              {(action || (isConnected && p.canEdit)) && (
                <div className="flex items-center gap-1">
                  {action}
                  {isConnected && p.canEdit && <DisconnectButton channel={key} title={card.title} isDemo={p.isDemo} />}
                </div>
              )}
            </div>
            {account && !waitingForCode && (
              <p className="mt-1 text-sm">
                <span className="text-muted-foreground">{ACCOUNT_LABEL[key]}:</span> <span className="font-medium break-all">{account}</span>
              </p>
            )}
            {waitingForCode && (
              <p className="mt-1 text-xs text-muted-foreground">Sobald jemand über deine Website schreibt, steht hier „Verbunden“.</p>
            )}
            {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
            {key === "web" && isConnected && p.webWidgetToken && (
              <WebsiteCode token={p.webWidgetToken} base={p.inboxUrl ?? "https://inbox.example"} isDemo={p.isDemo} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function DisconnectButton({ channel, title, isDemo }: { channel: ChannelKey; title: string; isDemo: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const confirm = () =>
    start(async () => {
      const r = await disconnectChannelAction(channel);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${title} getrennt.`);
      setOpen(false);
      router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="text-muted-foreground">
          <Unplug aria-hidden /> Trennen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title} trennen?</DialogTitle>
          <DialogDescription>
            Neue Nachrichten über {title} kommen dann nicht mehr bei dir an, und deine Assistentin antwortet dort nicht mehr. Bisherige Gespräche
            bleiben erhalten. Du kannst den Kanal später wieder verbinden.
            {isDemo && " (Demo: Es wird nur der Status geändert.)"}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Abbrechen</Button>
          </DialogClose>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" aria-hidden />} Trennen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WebsiteCode({ token, base, isDemo }: { token: string; base: string; isDemo: boolean }) {
  const code = widgetSnippet(base, token);
  return (
    <div className="mt-3 space-y-2">
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast.success("Code kopiert. Füge ihn auf deiner Website ein.");
          } catch {
            toast.error("Kopieren nicht möglich – markiere den Code unten und kopiere ihn von Hand.");
          }
        }}
      >
        <Copy aria-hidden /> Code kopieren
      </Button>
      {isDemo && <p className="text-xs text-muted-foreground">Demo: Der Code funktioniert erst mit einer echten Team-Inbox.</p>}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">So fügst du den Code ein</summary>
        <ul className="mt-2 space-y-1.5">
          {WEBSITE_GUIDES.map((g) => (
            <li key={g.name}>
              <span className="font-medium">{g.name}:</span> {g.steps}
            </li>
          ))}
        </ul>
        <pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 text-[11px] whitespace-pre-wrap break-all">{code}</pre>
      </details>
    </div>
  );
}
