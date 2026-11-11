import "server-only";
import nodemailer from "nodemailer";
import type { AppConfig } from "@/server/config";

/**
 * E-Mail-Versand an Inhaber·innen und Team (Budgetwarnung, neue Anfrage, Wochenbericht).
 * - Ohne SMTP-Konfiguration gibt es keinen Versender – Aufrufer überspringen den Versand, die Karte
 *   Einstellungen → Verbindungen sagt das offen. Nie ein stiller Ersatz.
 * - Im Demo-Modus wird grundsätzlich nichts verschickt.
 * - Fehler tragen eine Art (wie bei den anderen Anbindungen), keine Serverantworten mit Adressen.
 */

export type EmailMessage = { to: string[]; subject: string; text: string; html?: string };
export type EmailErrorKind = "auth" | "timeout" | "network" | "rejected" | "unknown";

export class EmailError extends Error {
  constructor(readonly kind: EmailErrorKind) {
    super(`E-Mail: ${kind}`);
    this.name = "EmailError";
  }
}

export interface EmailSender {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/** Was nodemailer an Transport braucht – in Tests durch einen Fake ersetzbar. */
export type MailTransport = { sendMail(options: { from: string; to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }): Promise<unknown> };

function classify(e: unknown): EmailErrorKind {
  const err = e as { code?: string; responseCode?: number };
  if (err?.code === "EAUTH" || err?.responseCode === 535 || err?.responseCode === 534) return "auth";
  if (err?.code === "ETIMEDOUT") return "timeout";
  if (err?.code === "ECONNECTION" || err?.code === "ECONNREFUSED" || err?.code === "EDNS" || err?.code === "ESOCKET" || err?.code === "ENOTFOUND") return "network";
  if (err?.code === "EENVELOPE" || (typeof err?.responseCode === "number" && err.responseCode >= 500)) return "rejected";
  return "unknown";
}

export function emailErrorMessage(e: unknown): string {
  const kind = e instanceof EmailError ? e.kind : "unknown";
  switch (kind) {
    case "auth":
      return "Der E-Mail-Server lehnt die Anmeldung ab. Bitte SMTP-Zugangsdaten prüfen.";
    case "timeout":
    case "network":
      return "Der E-Mail-Server ist nicht erreichbar. Wir versuchen es beim nächsten Anlass erneut.";
    case "rejected":
      return "Der E-Mail-Server hat die Nachricht abgelehnt. Bitte Absenderadresse prüfen.";
    default:
      return "Die E-Mail konnte nicht gesendet werden.";
  }
}

export function createSmtpSender(smtp: NonNullable<AppConfig["smtp"]>, transport?: MailTransport): EmailSender {
  const t: MailTransport =
    transport ??
    nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.password ?? "" } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  return {
    name: "smtp",
    async send(message) {
      const to = message.to.filter((a) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a));
      if (to.length === 0) return;
      try {
        // Jede Person einzeln – niemand sieht die Adressen der anderen
        for (const recipient of to) {
          await t.sendMail({
            from: smtp.from,
            to: recipient,
            subject: message.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
            text: message.text,
            html: message.html,
            headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
          });
        }
      } catch (e) {
        throw new EmailError(classify(e));
      }
    },
  };
}

/** Versender laut Konfiguration: SMTP im Connected-Modus, sonst keiner. */
export function getEmailSender(config: AppConfig): EmailSender | null {
  if (config.isDemo || !config.smtp) return null;
  return createSmtpSender(config.smtp);
}
