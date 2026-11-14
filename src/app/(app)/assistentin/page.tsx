import type { Metadata } from "next";
import { InlineTestChat } from "@/components/assistant/inline-test-chat";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { SettingsForm } from "@/components/knowledge/settings-form";
import { PageHeader } from "@/components/page-header";
import { questionnaireFor, sortByQuestionnaire } from "@/domain/branches";
import { requireStaffPage } from "@/server/auth/context";
import { getConversationDetail } from "@/server/queries/inbox";

export const metadata: Metadata = { title: "Assistentin" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AssistentinPage({ searchParams }: PageProps<"/assistentin">) {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const QUESTIONS = questionnaireFor(ctx.branch);
  const sp = await searchParams;
  const testId = typeof sp.test === "string" && UUID_RE.test(sp.test) ? sp.test : null;
  const [{ data: items }, { data: business }, test] = await Promise.all([
    ctx.db.from("knowledge_items").select("key, title, content, updated_at").eq("business_id", ctx.businessId).order("sort"),
    ctx.db.from("businesses").select("assistant_enabled, followup_enabled, booking_lead_minutes, booking_reminder_hours, review_request_enabled, review_url").eq("id", ctx.businessId).single(),
    testId ? getConversationDetail(ctx, testId) : Promise.resolve(null),
  ]);
  const knowledge = sortByQuestionnaire(items ?? [], QUESTIONS);
  const filled = knowledge.filter((k) => k.content.trim()).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Assistentin"
        description={`Erzähl ${ctx.assistantName}, was sie über ${ctx.branch.vocabulary.business_your_acc} wissen muss. Sie antwortet nur mit diesen Angaben.`}
      />
      {!canEdit && <p className="rounded-lg border bg-muted p-3 text-sm">Die Angaben ändert die Inhaberin oder ein Admin.</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="about-h" className="min-w-0 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="about-h" className="text-lg font-semibold">
              Über {ctx.branch.vocabulary.business_your_acc}
            </h2>
            <span className="text-sm text-muted-foreground">
              {filled} von {knowledge.length} beantwortet
            </span>
          </div>
          {knowledge.map((k) => {
            const q = QUESTIONS.find((x) => x.key === k.key);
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

          {business && (
            <details id="verhalten" className="scroll-mt-24 rounded-xl border bg-card p-4" open={ctx.externalBookingUrl ? true : undefined}>
              <summary className="cursor-pointer font-semibold">Verhalten</summary>
              <div className="mt-3">
                <SettingsForm
                  initial={{
                    assistant_enabled: business.assistant_enabled,
                    followup_enabled: business.followup_enabled,
                    booking_lead_minutes: business.booking_lead_minutes,
                    booking_reminder_hours: business.booking_reminder_hours === 2 || business.booking_reminder_hours === 48 ? business.booking_reminder_hours : business.booking_reminder_hours === null ? null : 24,
                  }}
                  canEdit={canEdit}
                  membershipFlow={ctx.branch.features.membership_flow === true}
                  bookingModel={ctx.branch.booking_model}
                  bookingPlural={ctx.branch.vocabulary.booking_plural}
                  externalBookingUrl={ctx.externalBookingUrl}
                  review={{ enabled: business.review_request_enabled, url: business.review_url ?? "" }}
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
