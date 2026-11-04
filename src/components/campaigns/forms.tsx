"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  changeCampaign,
  createCampaign,
  createTemplate,
  importContacts,
  setOveragePolicy,
  setTemplateStatus,
} from "@/server/actions/campaigns";
import type { ImportSummary } from "@/server/campaigns/import";

const selectClass = "h-9 w-full rounded-md border bg-card px-2 text-sm";

export function OveragePolicyForm({ initial, disabled }: { initial: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <Label htmlFor="overage">Wenn das Budget aufgebraucht ist</Label>
      <p className="text-xs text-muted-foreground">Antworten an Kund·innen laufen immer weiter.</p>
      <select
        id="overage"
        className={selectClass}
        defaultValue={initial}
        disabled={disabled || pending}
        onChange={(e) =>
          start(async () => {
            const r = await setOveragePolicy(e.target.value);
            if (r.ok) toast.success("Budgetregel gespeichert.");
            else toast.error(r.error);
          })
        }
      >
        <option value="stop_marketing">Werbung pausieren</option>
        <option value="pay_as_you_go">Weiter senden, Mehrverbrauch zahlen</option>
      </select>
    </div>
  );
}

export function TemplateForm() {
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        start(async () => {
          const r = await createTemplate({
            name: String(f.get("name") ?? ""),
            category: f.get("category") === "utility" ? "utility" : "marketing",
            body: String(f.get("body") ?? ""),
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success("Vorlage angelegt – jetzt bei Meta zur Prüfung einreichen.");
          form.reset();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="tpl-name">Name (wie bei Meta)</Label>
          <Input id="tpl-name" name="name" placeholder="reaktivierung_herbst" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="tpl-category">Kategorie</Label>
          <select id="tpl-category" name="category" className={selectClass} defaultValue="marketing">
            <option value="marketing">Marketing</option>
            <option value="utility">Service</option>
          </select>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="tpl-body">Text ({"{{1}}"} = Vorname)</Label>
        <Textarea
          id="tpl-body"
          name="body"
          rows={4}
          maxLength={1024}
          required
          defaultValue={"Hallo {{1}}, wir vermissen dich im Studio! Lust auf ein kostenloses Wiedereinstiegstraining? Antworte einfach hier. Keine Nachrichten mehr? Antworte mit STOPP."}
        />
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        Vorlage anlegen
      </Button>
    </form>
  );
}

export function TemplateStatusButtons({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition();
  const set = (s: string, msg: string) =>
    start(async () => {
      const r = await setTemplateStatus(id, s);
      if (r.ok) toast.success(msg);
      else toast.error(r.error);
    });
  return (
    <span className="flex flex-wrap gap-1">
      {status === "draft" && (
        <Button size="xs" variant="outline" disabled={pending} onClick={() => set("submitted", "Als eingereicht markiert.")}>
          Eingereicht
        </Button>
      )}
      {(status === "submitted" || status === "draft") && (
        <Button size="xs" variant="outline" disabled={pending} onClick={() => set("approved", "Als freigegeben markiert.")}>
          Von Meta freigegeben
        </Button>
      )}
      {status === "submitted" && (
        <Button size="xs" variant="ghost" disabled={pending} onClick={() => set("rejected", "Als abgelehnt markiert.")}>
          Abgelehnt
        </Button>
      )}
    </span>
  );
}

export function ImportForm() {
  const [pending, start] = useTransition();
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  return (
    <div className="space-y-3">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await importContacts(f);
            if (!r.ok) return void toast.error(r.error);
            setSummary(r.data ?? null);
            toast.success("Import abgeschlossen.");
          });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="import-file">Excel- oder CSV-Datei (max. 2 MB, 5.000 Zeilen)</Label>
          <Input id="import-file" name="file" type="file" accept=".xlsx,.csv" required />
          <p className="text-xs text-muted-foreground">
            Spalten: <strong>Name</strong>, <strong>Telefon</strong>, <strong>Einwilligung</strong> (ja/nein), optional Einwilligungsdatum, Letzter Besuch, Status.
            Ohne „ja“ wird keine Werbung gesendet; bestehende Abmeldungen bleiben immer erhalten.
          </p>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" className="mt-1" required />
          <span>Ich bestätige, dass für alle mit „ja“ markierten Personen eine dokumentierte Einwilligung in Werbung per WhatsApp vorliegt.</span>
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          Importieren
        </Button>
      </form>
      {summary && (
        <div role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p>
            Neu: {summary.created} · Aktualisiert: {summary.updated} · Einwilligung gespeichert: {summary.consentGranted}
            {summary.consentKeptRevoked > 0 && ` · Abmeldung beibehalten: ${summary.consentKeptRevoked}`}
          </p>
          {summary.issues.length > 0 && (
            <ul className="mt-2 list-disc pl-4 text-xs text-muted-foreground">
              {summary.issues.slice(0, 10).map((i) => (
                <li key={i.line}>
                  Zeile {i.line}: {i.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function CampaignForm({ templates, allowed }: { templates: { id: string; name: string; status: string }[]; allowed: boolean }) {
  const [pending, start] = useTransition();
  const [kind, setKind] = useState("reactivation");
  if (!allowed) return <p className="text-sm text-muted-foreground">Kampagnen und Reaktivierung sind im Tarif Pro enthalten.</p>;
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const form = e.currentTarget;
        start(async () => {
          const r = await createCampaign({
            name: String(f.get("name") ?? ""),
            kind: kind === "import" ? "import" : "reactivation",
            templateId: String(f.get("templateId") ?? ""),
            inactiveDays: kind === "reactivation" ? Number(f.get("inactiveDays")) : undefined,
            batchSize: Number(f.get("batchSize") ?? 20),
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Kampagne angelegt – ${r.data?.queued ?? 0} Empfänger·innen vorgemerkt.`);
          form.reset();
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="c-name">Name</Label>
        <Input id="c-name" name="name" required maxLength={80} placeholder="Reaktivierung Herbst" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="c-kind">Art</Label>
        <select id="c-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="reactivation">Reaktivierung (länger nicht da)</option>
          <option value="import">Importierte Kontakte mit Einwilligung</option>
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="c-template">Vorlage</Label>
        <select id="c-template" name="templateId" className={selectClass} required>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} {t.status === "approved" ? "" : `(${t.status})`}
            </option>
          ))}
        </select>
      </div>
      {kind === "reactivation" && (
        <div className="space-y-1">
          <Label htmlFor="c-days">Letzter Besuch länger her als (Tage)</Label>
          <Input id="c-days" name="inactiveDays" type="number" min={14} max={730} defaultValue={60} required />
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="c-batch">Paketgröße (je 5 Minuten)</Label>
        <Input id="c-batch" name="batchSize" type="number" min={1} max={50} defaultValue={20} />
      </div>
      <div className="flex items-end">
        <Button type="submit" size="sm" disabled={pending || templates.length === 0}>
          Kampagne anlegen
        </Button>
      </div>
    </form>
  );
}

export function CampaignActions({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition();
  const run = (action: "start" | "pause" | "cancel", msg: string) =>
    start(async () => {
      const r = await changeCampaign(id, action);
      if (!r.ok) return void toast.error(r.error);
      toast.success(action === "start" && r.data?.sent !== undefined ? `${msg} Erstes Paket: ${r.data.sent} gesendet.` : msg);
    });
  return (
    <span className="flex flex-wrap gap-1">
      {["draft", "paused", "paused_budget"].includes(status) && (
        <Button size="xs" disabled={pending} onClick={() => run("start", "Kampagne gestartet.")}>
          Starten
        </Button>
      )}
      {status === "running" && (
        <Button size="xs" variant="outline" disabled={pending} onClick={() => run("pause", "Kampagne pausiert.")}>
          Pausieren
        </Button>
      )}
      {["draft", "running", "paused", "paused_budget"].includes(status) && (
        <Button size="xs" variant="ghost" disabled={pending} onClick={() => run("cancel", "Kampagne abgebrochen.")}>
          Abbrechen
        </Button>
      )}
    </span>
  );
}
