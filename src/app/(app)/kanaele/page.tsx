import type { Metadata } from "next";
import { AlertTriangle, CheckCircle2, Plug } from "lucide-react";
import { ChatwootLinkForm } from "@/components/channels/chatwoot-link-form";
import { McpTokens } from "@/components/channels/mcp-tokens";
import { PageHeader } from "@/components/page-header";
import { requireStaffPage } from "@/server/auth/context";
import { formatBerlin } from "@/lib/time";

export const metadata: Metadata = { title: "Kanäle" };

export default async function KanaelePage() {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  if (!canEdit) {
    return (
      <div className="space-y-6">
        <PageHeader title="Kanäle" description="WhatsApp, Instagram, Messenger und Website-Chat über die Team-Inbox." />
        <p className="rounded-lg border bg-muted p-3 text-sm">Nur Inhaber·in oder Admin können Kanäle verwalten.</p>
      </div>
    );
  }

  const [{ data: link }, { count: pending }, { count: failed }, { data: tokens }] = await Promise.all([
    ctx.db
      .from("chatwoot_links")
      .select("account_id, handoff_team_id, handoff_label, whatsapp_inbox_id, status, last_event_at, updated_at")
      .eq("studio_id", ctx.studioId)
      .maybeSingle(),
    ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("studio_id", ctx.studioId).in("delivery_status", ["pending", "sending"]),
    ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("studio_id", ctx.studioId).eq("delivery_status", "failed"),
    ctx.db
      .from("mcp_tokens")
      .select("id, name, scopes, created_at, last_used_at, revoked_at")
      .eq("studio_id", ctx.studioId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const c = ctx.config;
  const problems: string[] = [];
  if (!c.encryptionKey) problems.push("APP_ENCRYPTION_KEY fehlt – Bot-Token und Webhook-Secret können nicht gespeichert werden.");
  if (!c.isDemo && !c.chatwoot.baseUrl) problems.push("CHATWOOT_BASE_URL fehlt – Antworten können nicht zugestellt werden.");
  const webhookBase = `${c.baseUrl}/api/channels/chatwoot/`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kanäle"
        description="WhatsApp, Instagram, Messenger und Website-Chat laufen über die Team-Inbox. Hier verbinden Sie Ihr Studio mit dem Inbox-Konto."
      />
      {c.isDemo && (
        <p className="rounded-lg border bg-muted p-3 text-sm">
          Demo-Modus: Antworten werden nur simuliert zugestellt – es verlassen keine Nachrichten das System.
        </p>
      )}
      {problems.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {problems.map((p) => (
            <p key={p} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {p}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <Plug className="size-4" aria-hidden /> Team-Inbox (Chatwoot)
          </h2>
          <ChatwootLinkForm
            webhookBase={webhookBase}
            initial={
              link
                ? {
                    accountId: String(link.account_id),
                    handoffTeamId: link.handoff_team_id ? String(link.handoff_team_id) : "",
                    handoffLabel: link.handoff_label,
                    whatsappInboxId: link.whatsapp_inbox_id ? String(link.whatsapp_inbox_id) : "",
                    status: link.status === "disabled" ? "disabled" : "active",
                  }
                : null
            }
          />
        </section>
        <aside className="space-y-3 rounded-xl border bg-card p-4 text-sm">
          <h2 className="font-semibold">Zustellung</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Verbindung</dt>
            <dd className="flex items-center gap-1.5">
              {link ? (
                <>
                  <CheckCircle2 className="size-4 text-primary" aria-hidden /> {link.status === "active" ? "aktiv" : "pausiert"}
                </>
              ) : (
                "nicht verbunden"
              )}
            </dd>
            <dt className="text-muted-foreground">Letztes Ereignis</dt>
            <dd>{link?.last_event_at ? formatBerlin(new Date(link.last_event_at), "dd.MM.yyyy, HH:mm") : "–"}</dd>
            <dt className="text-muted-foreground">In Zustellung</dt>
            <dd>{pending ?? 0}</dd>
            <dt className="text-muted-foreground">Fehlgeschlagen</dt>
            <dd>{failed ?? 0}</dd>
          </dl>
          <p className="text-xs text-muted-foreground">
            Fehlgeschlagene Zustellungen werden automatisch bis zu fünfmal mit wachsendem Abstand wiederholt.
          </p>
        </aside>
      </div>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 font-semibold">KI-Agenten (MCP-Zugänge)</h2>
        <McpTokens
          endpoint={`${c.baseUrl}/api/mcp`}
          tokens={(tokens ?? []).map((t) => ({
            id: t.id,
            name: t.name,
            scopes: t.scopes,
            createdAt: t.created_at,
            lastUsed: t.last_used_at ? formatBerlin(new Date(t.last_used_at), "dd.MM.yyyy, HH:mm") : null,
            revoked: Boolean(t.revoked_at),
          }))}
        />
      </section>
    </div>
  );
}
