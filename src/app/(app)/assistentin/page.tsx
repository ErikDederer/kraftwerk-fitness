import type { Metadata } from "next";
import { InlineTestChat } from "@/components/assistant/inline-test-chat";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { SettingsForm } from "@/components/knowledge/settings-form";
import { PageHeader } from "@/components/page-header";
import { questionFor, sortByQuestionnaire } from "@/domain/knowledge";
import { requireStaffPage } from "@/server/auth/context";
import { getConversationDetail } from "@/server/queries/inbox";

export const metadata: Metadata = { title: "Assistentin" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AssistentinPage({ searchParams }: PageProps<"/assistentin">) {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const sp = await searchParams;
  const testId = typeof sp.test === "string" && UUID_RE.test(sp.test) ? sp.test : null;
  const [{ data: items }, { data: studio }, test] = await Promise.all([
    ctx.db.from("knowledge_items").select("key, title, content, updated_at").eq("studio_id", ctx.studioId).order("sort"),
    ctx.db.from("studios").select("assistant_enabled, followup_enabled, booking_lead_minutes").eq("id", ctx.studioId).single(),
    testId ? getConversationDetail(ctx, testId) : Promise.resolve(null),
  ]);
  const knowledge = sortByQuestionnaire(items ?? []);
  const filled = knowledge.filter((k) => k.content.trim()).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Assistentin"
        description={`Erzähl ${ctx.assistantName}, was sie über dein Studio wissen muss. Sie antwortet nur mit diesen Angaben.`}
      />
      {!canEdit && <p className="rounded-lg border bg-muted p-3 text-sm">Die Angaben ändert die Inhaberin oder ein Admin.</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="about-h" className="min-w-0 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="about-h" className="text-lg font-semibold">
              Über dein Studio
            </h2>
            <span className="text-sm text-muted-foreground">
              {filled} von {knowledge.length} beantwortet
            </span>
          </div>
          {knowledge.map((k) => {
            const q = questionFor(k.key);
            return (
              <KnowledgeEditor
                key={k.key}
                itemKey={k.key}
                title={k.title}
                question={q?.question}
                example={q?.example}
                initial={k.content}
                updatedAt={k.updated_at}
                canEdit={canEdit}
              />
            );
          })}

          {studio && (
            <details className="rounded-xl border bg-card p-4">
              <summary className="cursor-pointer font-semibold">Verhalten</summary>
              <div className="mt-3">
                <SettingsForm
                  initial={{
                    assistant_enabled: studio.assistant_enabled,
                    followup_enabled: studio.followup_enabled,
                    booking_lead_minutes: studio.booking_lead_minutes,
                  }}
                  canEdit={canEdit}
                />
              </div>
            </details>
          )}
        </section>

        <div className="lg:sticky lg:top-[calc(var(--banner-h)+1.5rem)] lg:self-start">
          <InlineTestChat
            conversationId={test ? test.conversation.id : null}
            messages={test?.messages ?? []}
            allowedOrigin={new URL(ctx.config.baseUrl).origin}
            assistantName={ctx.assistantName}
            basePath="/assistentin"
          />
        </div>
      </div>
    </div>
  );
}
