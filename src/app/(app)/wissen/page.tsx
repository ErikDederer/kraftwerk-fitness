import type { Metadata } from "next";
import { Bot, ShieldCheck } from "lucide-react";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { ProfileForm } from "@/components/knowledge/profile-form";
import { ScheduleEditor } from "@/components/knowledge/schedule-editor";
import { SettingsForm } from "@/components/knowledge/settings-form";
import { PageHeader } from "@/components/page-header";
import { requireStaffPage } from "@/server/auth/context";

export const metadata: Metadata = { title: "Wissen & Regeln" };

export default async function WissenPage() {
  const ctx = await requireStaffPage();
  const canEdit = ctx.role === "owner" || ctx.role === "admin";
  const [{ data: items }, { data: studio }, { data: trainers }, { data: slots }] = await Promise.all([
    ctx.db.from("knowledge_items").select("key, title, content, updated_at").eq("studio_id", ctx.studioId).order("sort"),
    ctx.db.from("studios").select("name, assistant_name, address_form, crm_provider, assistant_enabled, followup_enabled, booking_lead_minutes").eq("id", ctx.studioId).single(),
    ctx.db.from("trainers").select("id, name, active").eq("studio_id", ctx.studioId).order("name"),
    ctx.db.from("trainer_availability").select("id, trainer_id, weekday, start_time, end_time").eq("studio_id", ctx.studioId).order("weekday").order("start_time"),
  ]);
  const a = ctx.config.assistant;
  const modelLabel =
    a.provider === "anthropic"
      ? `Anthropic ${a.anthropicModel} (serverseitig)`
      : a.provider === "openai"
        ? `OpenAI ${a.openaiModel} (serverseitig)`
        : "Deterministischer Demo-Modus (kein externes Sprachmodell)";

  return (
    <div className="space-y-6">
      <PageHeader title="Wissen & Regeln" description="Grundlage für die Antworten der Assistenz. Preise und Bedingungen nennt sie nur, wenn sie hier stehen." />
      {!canEdit && (
        <p className="rounded-lg border bg-muted p-3 text-sm">Nur Inhaber·in oder Admin können Inhalte und Schalter ändern.</p>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {(items ?? []).map((k) => (
            <KnowledgeEditor key={k.key} itemKey={k.key} title={k.title} initial={k.content} updatedAt={k.updated_at} canEdit={canEdit} />
          ))}
        </div>
        <aside className="space-y-4">
          <h2 className="text-sm font-semibold">Studio-Profil</h2>
          {studio && (
            <ProfileForm
              initial={{ name: studio.name, assistant_name: studio.assistant_name, address_form: studio.address_form === "sie" ? "sie" : "du", crm_provider: studio.crm_provider === "magicline" ? "magicline" : "internal" }}
              canEdit={canEdit}
            />
          )}
          <h2 className="text-sm font-semibold">Trainer·innen & buchbare Zeiten</h2>
          <ScheduleEditor
            canEdit={canEdit}
            trainers={(trainers ?? []).map((t) => ({
              id: t.id,
              name: t.name,
              active: t.active,
              slots: (slots ?? [])
                .filter((s) => s.trainer_id === t.id)
                .map((s) => ({ id: s.id, weekday: s.weekday, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5) })),
            }))}
          />
          <h2 className="text-sm font-semibold">Schalter</h2>
          {studio && (
            <SettingsForm
              initial={{
                assistant_enabled: studio.assistant_enabled,
                followup_enabled: studio.followup_enabled,
                booking_lead_minutes: studio.booking_lead_minutes,
              }}
              canEdit={canEdit}
            />
          )}
          <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            <h2 className="flex items-center gap-2 font-semibold">
              <Bot className="size-4" aria-hidden /> Assistenz
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Modell</dt>
              <dd>{modelLabel}</dd>
              <dt className="text-muted-foreground">Werkzeugaufrufe</dt>
              <dd>max. {a.maxToolCalls} je Nachricht</dd>
              <dt className="text-muted-foreground">Zeitlimit</dt>
              <dd>{a.timeoutMs / 1000} s</dd>
              <dt className="text-muted-foreground">Kontext</dt>
              <dd>letzte {a.maxHistoryMessages} Nachrichten dieses Gesprächs</dd>
              <dt className="text-muted-foreground">Tageslimit</dt>
              <dd>{a.dailyModelCallLimit} Modellaufrufe (nur externes Modell)</dd>
            </dl>
          </div>
          <div className="flex gap-2 rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <p>
              Die Assistenz stellt sich in jedem Gespräch als KI vor. Buchungen, Einwilligungen, Abmeldungen und Versand entscheidet der Server –
              nicht das Sprachmodell. Gesundheitsangaben werden nicht an das Modell weitergegeben.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
