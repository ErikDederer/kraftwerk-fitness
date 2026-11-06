"use client";

import { useVocabulary } from "@/components/branch/branch-provider";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { explainEmptyAudience, renderTemplate } from "@/domain/pricing";
import { cn } from "@/lib/utils";
import { changeCampaign, createCampaign, previewAudience, type AudiencePreview } from "@/server/actions/campaigns";
import { ImportForm, TemplateForm, TemplateStatusButtons } from "./forms";

export type WizardTemplate = { id: string; name: string; body: string; status: string; category: string };

const STEPS = ["Wen?", "Welcher Text?", "Wie viele pro Tag?", "Vorschau"] as const;
const DAY_OPTIONS = [30, 60, 90, 180];
const PACE_OPTIONS = [10, 25, 50, 100];
const TEMPLATE_STATUS: Record<string, string> = { draft: "Entwurf", submitted: "bei Meta eingereicht", approved: "freigegeben", rejected: "abgelehnt" };

const eur = (v: number, digits = 2) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits });

function Choice({ checked, onSelect, title, children, name, value }: { checked: boolean; onSelect: () => void; title: string; children?: React.ReactNode; name: string; value: string }) {
  return (
    <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", checked ? "border-primary bg-accent/40" : "hover:bg-muted/50")}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} className="mt-1 accent-[var(--primary)]" />
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-medium">{title}</span>
        {children}
      </span>
    </label>
  );
}

/**
 * „Kunden zurückholen“ in vier Schritten: Wen? → Welcher Text? → Wie viele pro Tag? → Vorschau → Starten.
 * Import und neue Vorlage sind Teil der Schritte, keine eigenen Formulare auf der Seite.
 */
export function WinbackWizard({ templates, exampleName, defaultBody }: { templates: WizardTemplate[]; exampleName: string; defaultBody: string }) {
  const router = useRouter();
  const v = useVocabulary();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<"reactivation" | "import">("reactivation");
  const [days, setDays] = useState(60);
  const [templateId, setTemplateId] = useState<string | null>(templates.find((t) => t.status === "approved")?.id ?? templates[0]?.id ?? null);
  const [writing, setWriting] = useState(templates.length === 0);
  const [pace, setPace] = useState(25);
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [pending, start] = useTransition();

  // Ohne Auswahl gilt die zuletzt angelegte Vorlage (z. B. gerade neu geschrieben)
  const template = templates.find((t) => t.id === templateId) ?? templates.at(-1) ?? null;
  const canNext = step === 0 || (step === 1 && template !== null) || step === 2;

  const loadPreview = () =>
    start(async () => {
      const r = await previewAudience({ kind, inactiveDays: kind === "reactivation" ? days : undefined, dailyLimit: pace });
      if (!r.ok) return void toast.error(r.error);
      setPreview(r.data ?? null);
    });

  const go = (next: number) => {
    setStep(next);
    if (next === 3) loadPreview();
  };

  const launch = () =>
    start(async () => {
      if (!template) return;
      const created = await createCampaign({
        name: `Kunden zurückholen · ${new Date().toLocaleDateString("de-DE", { day: "numeric", month: "long" })}`,
        kind,
        templateId: template.id,
        inactiveDays: kind === "reactivation" ? days : undefined,
        dailyLimit: pace,
      });
      if (!created.ok || !created.data) return void toast.error(created.ok ? "Fehler" : created.error);
      const started = await changeCampaign(created.data.id, "start");
      if (!started.ok) {
        toast.error(`Gespeichert, aber noch nicht gestartet: ${started.error}`);
      } else {
        toast.success(`Gestartet – ${created.data.queued} Personen vorgemerkt, heute ${started.data?.sent ?? 0} gesendet.`);
      }
      setStep(0);
      setPreview(null);
      router.refresh();
    });

  return (
    <section aria-labelledby="wizard-h" className="rounded-xl border bg-card">
      <div className="border-b px-5 py-4">
        <h2 id="wizard-h" className="font-semibold">
          Neue Aktion
        </h2>
        <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Fortschritt">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-1.5", i === step ? "font-medium text-foreground" : "text-muted-foreground")}>
              <span className={cn("grid size-5 place-items-center rounded-full border text-[11px]", i < step && "border-primary bg-primary text-primary-foreground", i === step && "border-primary text-primary")}>
                {i < step ? <Check className="size-3" aria-hidden /> : i + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-4 p-5">
        {step === 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm text-muted-foreground">Wen möchtest du anschreiben?</legend>
            <Choice name="audience" value="reactivation" checked={kind === "reactivation"} onSelect={() => setKind("reactivation")} title={`${v.customer_plural}, die länger nicht da waren`}>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-muted-foreground">
                seit mindestens
                <select
                  aria-label="Tage ohne Besuch"
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  onClick={(e) => e.stopPropagation()}
                  className="h-8 rounded-md border bg-card px-2 text-sm text-foreground"
                >
                  {DAY_OPTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d} Tagen
                    </option>
                  ))}
                </select>
              </span>
            </Choice>
            <Choice name="audience" value="import" checked={kind === "import"} onSelect={() => setKind("import")} title="Eine Liste aus Excel">
              <span className="text-muted-foreground">{`Zum Beispiel ehemalige ${v.customer_plural} aus deiner Buchungssoftware.`}</span>
            </Choice>
            {kind === "import" && (
              <div className="rounded-lg border bg-muted/30 p-3">
                <ImportForm />
              </div>
            )}
            <p className="text-xs text-muted-foreground">Es bekommt nur, wer eingewilligt hat – höchstens eine Nachricht pro Quartal.</p>
          </fieldset>
        )}

        {step === 1 && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm text-muted-foreground">Welchen Text sollen sie bekommen?</legend>
            {templates.map((t) => (
              <Choice key={t.id} name="template" value={t.id} checked={template?.id === t.id} onSelect={() => setTemplateId(t.id)} title={t.name.replaceAll("_", " ")}>
                <span className="mt-1 block whitespace-pre-line text-muted-foreground">{renderTemplate(t.body, [exampleName])}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{TEMPLATE_STATUS[t.status] ?? t.status}</span>
              </Choice>
            ))}
            {template && template.status !== "approved" && (
              <div className="rounded-lg border border-status-team-required/30 bg-status-team-required-bg p-3 text-sm">
                <p>Meta muss diesen Text erst freigeben. Das dauert meist ein paar Stunden.</p>
                <div className="mt-2">
                  <TemplateStatusButtons id={template.id} status={template.status} />
                </div>
              </div>
            )}
            {writing ? (
              <div className="rounded-lg border bg-muted/30 p-3">
                <TemplateForm defaultBody={defaultBody} />
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setWriting(true)}>
                Neuen Text schreiben
              </Button>
            )}
          </fieldset>
        )}

        {step === 2 && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm text-muted-foreground">Wie viele Nachrichten pro Tag? Wenige auf einmal wirken persönlicher – und dein Team kommt mit den Antworten hinterher.</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PACE_OPTIONS.map((p) => (
                <Choice key={p} name="pace" value={String(p)} checked={pace === p} onSelect={() => setPace(p)} title={`${p} pro Tag`} />
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Label htmlFor="pace-custom" className="text-sm font-normal text-muted-foreground">
                oder eigene Zahl:
              </Label>
              <Input id="pace-custom" type="number" min={1} max={1000} value={pace} onChange={(e) => setPace(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} className="h-8 w-24" />
            </div>
          </fieldset>
        )}

        {step === 3 && (
          <div className="space-y-3" aria-live="polite">
            {!preview || pending ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" aria-hidden /> Wird berechnet …
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-sm text-muted-foreground">Bekommen eine Nachricht</p>
                    <p className="text-2xl font-semibold tabular-nums">{preview.eligible}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-sm text-muted-foreground">Geschätzte Kosten</p>
                    <p className="text-2xl font-semibold tabular-nums">{eur(preview.costEur)}</p>
                    <p className="text-xs text-muted-foreground">je {eur(preview.pricePerMessageEur, 4)} · Budget frei: {eur(preview.budgetLeftEur)}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-sm text-muted-foreground">Dauer</p>
                    <p className="text-2xl font-semibold tabular-nums">
                      {preview.days} {preview.days === 1 ? "Tag" : "Tage"}
                    </p>
                    <p className="text-xs text-muted-foreground">bei {pace} pro Tag</p>
                  </div>
                </div>
                {preview.eligible === 0 && (
                  <div role="note" className="rounded-lg border border-status-team-required/30 bg-status-team-required-bg p-3 text-sm">
                    <p className="font-medium">Gerade bekommt niemand eine Nachricht – deshalb kannst du noch nicht starten.</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {explainEmptyAudience(preview, { kind, inactiveDays: days, nextQuarter: preview.nextQuarter }).map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.eligible > 0 && (preview.withoutConsent > 0 || preview.blockedThisQuarter > 0) && (
                  <p className="text-xs text-muted-foreground">
                    Nicht dabei: {preview.withoutConsent > 0 && `${preview.withoutConsent} ohne Einwilligung`}
                    {preview.withoutConsent > 0 && preview.blockedThisQuarter > 0 && " · "}
                    {preview.blockedThisQuarter > 0 && `${preview.blockedThisQuarter} schon in diesem Quartal angeschrieben`}
                  </p>
                )}
                {template && (
                  <div className="rounded-lg bg-muted/40 p-3 text-sm">
                    <p className="mb-1 text-xs text-muted-foreground">So sieht die Nachricht aus:</p>
                    <p className="whitespace-pre-line">{renderTemplate(template.body, [exampleName])}</p>
                  </div>
                )}
                {preview.costEur > preview.budgetLeftEur && (
                  <p className="text-sm text-status-team-required">Die Kosten liegen über deinem freien Budget. Was passiert, legst du unter Einstellungen → Tarif & Budget fest.</p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t px-5 py-3">
        <Button variant="ghost" onClick={() => go(step - 1)} disabled={step === 0 || pending}>
          <ArrowLeft aria-hidden /> Zurück
        </Button>
        {step < 3 ? (
          <Button onClick={() => go(step + 1)} disabled={!canNext || pending}>
            Weiter <ArrowRight aria-hidden />
          </Button>
        ) : (
          <Button onClick={launch} disabled={pending || !preview || preview.eligible === 0 || template?.status !== "approved"}>
            <Rocket aria-hidden /> Starten
          </Button>
        )}
      </div>
    </section>
  );
}
