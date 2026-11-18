import type { Metadata } from "next";
import { branchView } from "@/server/branches";
import Link from "next/link";
import { ArrowLeft, IdCard, MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ContactCard } from "@/components/inbox/contact-card";
import { ConversationList } from "@/components/inbox/conversation-list";
import { ChatThread } from "@/components/inbox/chat-thread";
import { LiveProvider } from "@/components/inbox/live-updates";
import { NewConversationButton } from "@/components/inbox/new-conversation-button";
import { Simulator } from "@/components/inbox/simulator";
import { StaffComposer } from "@/components/inbox/staff-composer";
import { ThreadActions } from "@/components/inbox/thread-actions";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { isConversationStatus } from "@/domain/labels";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/context";
import { createServiceClient } from "@/server/supabase/clients";
import { getConversationDetail, listConversations } from "@/server/queries/inbox";

export const metadata: Metadata = { title: "Gespräche" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function GespraechePage({ searchParams }: PageProps<"/gespraeche">) {
  const ctx = await requireStaffPage();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : undefined;
  const status = isConversationStatus(sp.status) ? sp.status : undefined;
  const test = sp.test === "1";
  const selectedId = typeof sp.c === "string" && UUID_RE.test(sp.c) ? sp.c : undefined;

  const [{ items, nextCursor }, detail] = await Promise.all([
    listConversations(ctx, { q, status, test }),
    selectedId ? getConversationDetail(ctx, selectedId) : Promise.resolve(null),
  ]);
  const allowedOrigin = new URL(ctx.config.baseUrl).origin;
  const simulatorEnabled = ctx.config.isDemo || process.env.NODE_ENV !== "production" || ctx.role === "owner" || ctx.role === "admin";
  // Link in die Team-Inbox (Account-ID ist nicht geheim; Lesen business-gebunden über den Server)
  const inboxBase = ctx.config.chatwoot.publicUrl;
  const { data: cwLink } = inboxBase
    ? await createServiceClient().from("chatwoot_links").select("account_id").eq("business_id", ctx.businessId).maybeSingle()
    : { data: null };
  const backParams = new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(test ? { test: "1" } : {}) }).toString();
  const backHref = `/gespraeche${backParams ? `?${backParams}` : ""}`;

  return (
    <LiveProvider conversationId={detail?.conversation.id}>
    <div className="-mx-4 -my-6 flex h-[calc(100dvh-var(--banner-h)-3.25rem)] sm:-mx-6 lg:-mx-8 lg:h-[calc(100dvh-var(--banner-h))]">
      {/* Liste */}
      <section
        aria-label="Gesprächsliste"
        className={cn("flex w-full flex-col border-r bg-card lg:w-80 lg:shrink-0", detail && "hidden lg:flex")}
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-3">
          <h1 className="text-lg font-semibold">Gespräche</h1>
          {simulatorEnabled && <NewConversationButton />}
        </div>
        <ConversationList items={items} nextCursor={nextCursor} selectedId={selectedId} q={q} status={status} test={test} />
      </section>

      {/* Verlauf */}
      <section aria-label="Gesprächsverlauf" className={cn("flex min-w-0 flex-1 flex-col", !detail && "hidden lg:flex")}>
        {!detail ? (
          <div className="grid flex-1 place-items-center p-6">
            <EmptyState icon={MessagesSquare} title={selectedId ? "Gespräch nicht gefunden" : "Kein Gespräch ausgewählt"}>
              {items.length === 0
                ? "Noch keine Gespräche. Verbinde unter Einstellungen einen Kanal – neue Nachrichten erscheinen dann hier."
                : "Wähle links ein Gespräch aus."}
            </EmptyState>
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-3">
              <Link href={backHref} className="rounded-md p-1 hover:bg-muted lg:hidden" aria-label="Zurück zur Liste">
                <ArrowLeft className="size-4" />
              </Link>
              <div className="min-w-[11rem] flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 className="min-w-0 max-w-full truncate font-semibold">{detail.contact.display_name}</h2>
                  <StatusBadge status={detail.conversation.status} className="shrink-0" />
                </div>
                {detail.conversation.assignedName && detail.conversation.status === "team_active" && (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">bei {detail.conversation.assignedName}</p>
                )}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {simulatorEnabled && !detail.conversation.chatwootConversationId && (
                  <Simulator
                    conversationId={detail.conversation.id}
                    contactName={detail.contact.display_name}
                    channel={detail.conversation.channel}
                    messages={detail.messages}
                    allowedOrigin={allowedOrigin}
                    businessName={ctx.businessName}
                    assistantName={ctx.assistantName}
                  />
                )}
                <ThreadActions
                  conversationId={detail.conversation.id}
                  status={detail.conversation.status}
                  assignedToMe={detail.conversation.assignedToMe}
                  inboxUrl={
                    cwLink && detail.conversation.chatwootConversationId
                      ? `${inboxBase}/app/accounts/${cwLink.account_id}/conversations/${detail.conversation.chatwootConversationId}`
                      : undefined
                  }
                />
                <Sheet>
                  <SheetTrigger asChild>
                    <Button size="icon-sm" variant="ghost" className="min-[1400px]:hidden" aria-label="Kundenkarte" title="Kundenkarte">
                      <IdCard aria-hidden />
                    </Button>
                  </SheetTrigger>
                  <SheetContent className="overflow-y-auto p-0">
                    <SheetHeader className="sr-only">
                      <SheetTitle>Kundenkarte</SheetTitle>
                    </SheetHeader>
                    <ContactCard detail={detail} branch={branchView(ctx.branch, ctx.externalBookingUrl)} />
                  </SheetContent>
                </Sheet>
              </div>
            </header>
            <ChatThread
              key={detail.conversation.id}
              conversationId={detail.conversation.id}
              initialMessages={detail.messages}
              olderCursor={detail.olderCursor}
              allowedOrigin={allowedOrigin}
            />
            {detail.conversation.status !== "closed" && (
              <StaffComposer
                conversationId={detail.conversation.id}
                canWrite={detail.conversation.status === "team_active" && detail.conversation.assignedToMe}
              />
            )}
          </>
        )}
      </section>

      {/* Kundenkarte */}
      {detail && (
        <aside aria-label="Kundenkarte" className="hidden w-80 shrink-0 overflow-y-auto border-l bg-card min-[1400px]:block">
          <ContactCard detail={detail} branch={branchView(ctx.branch, ctx.externalBookingUrl)} />
        </aside>
      )}
    </div>
    </LiveProvider>
  );
}
