import { PiggyBank } from "lucide-react";
import { monthProjection, savings, whatsappSavings, type ChannelCounts, type WhatsAppPrices } from "@/domain/kpis";
import { berlinYmd, formatBerlin } from "@/lib/time";
import { SavingsForm } from "./savings-form";

const eur = (v: number, digits = 2) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
const num = (v: number) => v.toLocaleString("de-DE");

/**
 * Ersparnis im laufenden Monat: Arbeitszeit durch Antworten der Assistentin und WhatsApp-Kosten,
 * weil Kund·innen selbst schreiben (Service-Fenster) statt dass der Betrieb Werbe-Vorlagen sendet.
 */
export function SavingsCard({
  periodStart,
  replies,
  channels,
  prices,
  minutesPerReply,
  hourlyRateEur,
  canEdit,
}: {
  periodStart: string;
  replies: number;
  channels: ChannelCounts;
  prices: WhatsAppPrices;
  minutesPerReply: number;
  hourlyRateEur: number;
  canEdit: boolean;
}) {
  const time = savings(replies, minutesPerReply, hourlyRateEur);
  const wa = whatsappSavings(channels, prices);
  const since = formatBerlin(new Date(`${periodStart}T12:00:00Z`), "d. MMMM");
  const total = time.eur + wa.savedEur;
  const projection = monthProjection(total, periodStart, berlinYmd(new Date()));

  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="savings">
      <h2 id="savings" className="flex items-center gap-2 font-semibold">
        <PiggyBank className="size-4" aria-hidden /> Ersparnis seit {since}
      </h2>

      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <div>
          <p className="text-sm text-muted-foreground">Gesamt</p>
          <p className="text-2xl font-semibold tabular-nums">{eur(total)}</p>
          <p className="text-xs text-muted-foreground">
            Hochgerechnet auf den Monat: <span className="font-medium text-foreground">{eur(projection.projectedEur, 0)}</span>
            {projection.rough && " (grobe Schätzung)"}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Arbeitszeit</p>
          <p className="text-2xl font-semibold tabular-nums">{num(time.hours)} h</p>
          <p className="text-xs text-muted-foreground">
            {num(replies)} Antworten der Assistentin · {eur(time.eur)}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">WhatsApp-Kosten gespart</p>
          <p className="text-2xl font-semibold tabular-nums">{eur(wa.savedEur)}</p>
          <p className="text-xs text-muted-foreground">weil Kund·innen selbst geschrieben haben</p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 border-t pt-3 text-sm sm:grid-cols-2">
        <div>
          <h3 className="mb-1 font-medium">Gespart</h3>
          <ul className="space-y-1.5">
            <li>
              <span className="font-medium tabular-nums">{num(channels.whatsappCustomerStarted)}</span> WhatsApp-Gespräche von Kund·innen begonnen:{" "}
              {wa.serviceCostEur === 0 ? "kostenlos" : eur(wa.serviceCostEur)}
              <span className="block text-xs text-muted-foreground">
                Als Werbe-Nachricht hätten sie {eur(wa.avoidedMarketingEur)} gekostet → <span className="font-medium">{eur(wa.savedEur)} gespart</span>
              </span>
            </li>
            <li>
              <span className="font-medium tabular-nums">{num(channels.freeChannels)}</span> Gespräche über Instagram, Messenger und Website-Chat: kostenlos
            </li>
          </ul>
        </div>
        <div>
          <h3 className="mb-1 font-medium">Deine Werbekosten</h3>
          <p>
            <span className="font-medium tabular-nums">{num(channels.whatsappMarketing)}</span> Werbe-Nachrichten („Kunden zurückholen“):{" "}
            <span className="font-medium">{eur(wa.marketingCostEur)}</span>
          </p>
          <p className="text-xs text-muted-foreground">Ausgegeben, nicht gespart – wird von deinem Budget abgezogen.</p>
        </div>
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">So rechnen wir</summary>
        <div className="mt-2 space-y-3 text-xs text-muted-foreground">
          <p>
            Schreibt eine Kundin dich zuerst an, ist das ein Service-Gespräch: Die ersten {num(prices.freeServicePerMonth)} im Monat sind
            kostenlos, danach {eur(prices.serviceEur, 4)} je Gespräch. Beginnst du ein Gespräch mit einer Werbe-Vorlage, berechnet Meta{" "}
            {eur(prices.marketingEur, 4)} (Hinweis-Vorlagen wie Terminerinnerungen: {eur(prices.utilityEur, 4)}). Instagram, Messenger und der
            Website-Chat kosten nichts. Arbeitszeit: {num(minutesPerReply)} Minuten je Antwort zu {eur(hourlyRateEur)} je Stunde. Noch frei
            diesen Monat: {num(wa.freeServiceLeft)} Service-Gespräche.
          </p>
          {canEdit && <SavingsForm minutes={minutesPerReply} rate={hourlyRateEur} />}
        </div>
      </details>
    </section>
  );
}
