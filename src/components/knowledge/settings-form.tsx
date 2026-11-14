"use client";

import { useState, useTransition } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { InfoTip } from "@/components/info-tip";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import { updateBusinessSettings, updateExternalBookingLink, updateReviewSettings } from "@/server/actions/knowledge";

type Settings = { assistant_enabled: boolean; followup_enabled: boolean; booking_lead_minutes: number; booking_reminder_hours: 2 | 24 | 48 | null };

function Row({ id, label, hint, info, children }: { id: string; label: string; hint: string; info?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <Label htmlFor={id} className="font-medium">
          {label}
        </Label>
        <p id={`${id}-hint`} className="mt-0.5 text-xs text-muted-foreground">
          {hint}
          {info && <InfoTip>{info}</InfoTip>}
        </p>
      </div>
      {children}
    </div>
  );
}

export function SettingsForm({
  initial,
  canEdit,
  membershipFlow = false,
  bookingModel = "slot",
  bookingPlural = "Termine",
  externalBookingUrl = null,
  review = { enabled: false, url: "" },
}: {
  /** Bewertungsbitte nach dem Termin (Standard aus) */
  review?: { enabled: boolean; url: string };
  initial: Settings;
  canEdit: boolean;
  /** Nur Branchen mit Online-Anmeldung kennen die Erinnerung nach dem Anmeldelink */
  membershipFlow?: boolean;
  bookingModel?: "slot" | "stay" | "lead";
  bookingPlural?: string;
  externalBookingUrl?: string | null;
}) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const saveLink = (url: string) =>
    start(async () => {
      const r = await updateExternalBookingLink(url);
      if (r.ok) {
        toast.success(url.trim() ? "Buchungslink gespeichert. Die Assistentin verschickt ab jetzt den Link." : "Buchungslink entfernt. Die Assistentin bucht wieder selbst.");
        router.refresh();
      } else toast.error(r.error);
    });
  const ownCalendar = bookingModel !== "lead" && !externalBookingUrl;
  const [reviewOn, setReviewOn] = useState(review.enabled);
  const [reviewUrl, setReviewUrl] = useState(review.url);
  const saveReview = (enabled: boolean, url: string) =>
    start(async () => {
      const r = await updateReviewSettings({ enabled, url });
      if (r.ok) {
        setReviewOn(enabled);
        toast.success(enabled ? "Gespeichert. Die Assistentin fragt nach der Buchung, ob sie um eine Bewertung bitten darf." : "Gespeichert.");
        router.refresh();
      } else toast.error(r.error);
    });
  const save = (next: Settings) => {
    setS(next);
    start(async () => {
      const r = await updateBusinessSettings(next);
      if (r.ok) toast.success("Einstellungen gespeichert.");
      else {
        toast.error(r.error);
        setS(s);
      }
    });
  };
  return (
    <div className="divide-y rounded-xl border bg-card px-4">
      <Row id="assistant-enabled" label="Assistentin aktiv" hint="Aus: Neue Nachrichten gehen direkt an dein Team."
        info="Kund·innen bekommen dann nur eine kurze automatische Eingangsbestätigung.">
        <Switch
          id="assistant-enabled"
          aria-describedby="assistant-enabled-hint"
          checked={s.assistant_enabled}
          disabled={!canEdit || pending}
          onCheckedChange={(v) => save({ ...s, assistant_enabled: v })}
        />
      </Row>
      {membershipFlow && <Row
        id="followup-enabled"
        label="Eine Erinnerung nach dem Anmeldelink"
        hint="Nur wenn die Person im Chat zugestimmt hat."
        info="Zusätzlich: keine Abmeldung, Status „Link gesendet“, die Assistentin ist zuständig – höchstens eine Erinnerung je Kontakt."
      >
        <Switch
          id="followup-enabled"
          aria-describedby="followup-enabled-hint"
          checked={s.followup_enabled}
          disabled={!canEdit || pending}
          onCheckedChange={(v) => save({ ...s, followup_enabled: v })}
        />
      </Row>}
      <Row id="marketing" label="Werbung („Kunden zurückholen“)" hint="Nur über „Kunden zurückholen“ und nur mit Einwilligung."
        info="Mit einem von Meta freigegebenen Text, höchstens eine Nachricht pro Person und Quartal. Die Assistentin sendet nie von sich aus Werbung.">
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden /> geregelt
        </span>
      </Row>
      {bookingModel !== "lead" && (
        <div className="py-3">
          <Label htmlFor="booking-link" className="font-medium">
            Eigene Buchungssoftware
          </Label>
          <p id="booking-link-hint" className="mt-0.5 text-xs text-muted-foreground">
            Buchst du schon woanders online? Trag den Link ein – die Assistentin schickt ihn dann, statt selbst zu buchen.
            <InfoTip>Leer lassen, wenn die Assistentin {bookingPlural} direkt in deinem Tresen-Kalender buchen soll.</InfoTip>
          </p>
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveLink(String(new FormData(e.currentTarget).get("booking-link") ?? ""));
            }}
          >
            <Input
              id="booking-link"
              name="booking-link"
              type="url"
              inputMode="url"
              placeholder="https://…"
              defaultValue={externalBookingUrl ?? ""}
              disabled={!canEdit}
              className="min-w-0 flex-1 basis-56"
              aria-describedby="booking-link-hint"
            />
            {canEdit && (
              <Button size="sm" variant="outline" type="submit" disabled={pending}>
                Speichern
              </Button>
            )}
          </form>
        </div>
      )}
      {ownCalendar && (
        <Row
          id="booking-reminder"
          label="Erinnerung vor dem Termin"
          hint="Kurze Nachricht im Chat. Verschieben oder absagen geht direkt per Antwort."
          info="Höchstens eine Erinnerung je Buchung, nie nach einer Abmeldung. Bei WhatsApp außerhalb von 24 Stunden nach der letzten Nachricht nur mit freigegebener Vorlage „termin_erinnerung“ – sonst entfällt sie."
        >
          <select
            id="booking-reminder"
            aria-describedby="booking-reminder-hint"
            className="h-8 rounded-md border bg-card px-2 text-sm"
            value={s.booking_reminder_hours === null ? "off" : String(s.booking_reminder_hours)}
            disabled={!canEdit || pending}
            onChange={(e) => {
              const v = e.currentTarget.value;
              save({ ...s, booking_reminder_hours: v === "off" ? null : (Number(v) as 2 | 24 | 48) });
            }}
          >
            <option value="off">Aus</option>
            <option value="2">2 Stunden vorher</option>
            <option value="24">1 Tag vorher</option>
            <option value="48">2 Tage vorher</option>
          </select>
        </Row>
      )}
      {ownCalendar && (
        <div className="py-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor="review-enabled" className="font-medium">
                Nach dem Termin um eine Bewertung bitten
              </Label>
              <p id="review-enabled-hint" className="mt-0.5 text-xs text-muted-foreground">
                Nur wenn die Person im Chat zugestimmt hat.
                <InfoTip>Die Assistentin fragt nach der Buchung einmal um Erlaubnis. Höchstens eine Bitte je Termin und je Person in 90 Tagen, nie nach einer Abmeldung.</InfoTip>
              </p>
            </div>
            <Switch
              id="review-enabled"
              aria-describedby="review-enabled-hint"
              checked={reviewOn}
              disabled={!canEdit || pending}
              onCheckedChange={(v) => saveReview(v, reviewUrl)}
            />
          </div>
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveReview(reviewOn, reviewUrl);
            }}
          >
            <Label htmlFor="review-url" className="sr-only">
              Link zu deiner Bewertungsseite
            </Label>
            <Input
              id="review-url"
              type="url"
              inputMode="url"
              placeholder="Link zu deiner Bewertungsseite (https://…)"
              value={reviewUrl}
              onChange={(e) => setReviewUrl(e.currentTarget.value)}
              disabled={!canEdit}
              className="min-w-0 flex-1 basis-56"
            />
            {canEdit && (
              <Button size="sm" variant="outline" type="submit" disabled={pending}>
                Speichern
              </Button>
            )}
          </form>
        </div>
      )}
      {ownCalendar && <Row id="lead" label="Mindestvorlauf für Buchungen (Minuten)" hint="So viele Minuten vorher muss spätestens gebucht werden.">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Number(new FormData(e.currentTarget).get("lead"));
            if (Number.isInteger(v) && v >= 0 && v <= 10080) save({ ...s, booking_lead_minutes: v });
            else toast.error("Bitte 0 bis 10080 Minuten angeben.");
          }}
        >
          <Input id="lead" name="lead" type="number" min={0} max={10080} defaultValue={s.booking_lead_minutes} disabled={!canEdit} className="w-24" aria-describedby="lead-hint" />
          {canEdit && (
            <Button size="sm" variant="outline" type="submit" disabled={pending}>
              Speichern
            </Button>
          )}
        </form>
      </Row>}
    </div>
  );
}
