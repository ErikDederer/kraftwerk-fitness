import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getBusinessBilling, recordBudgetAlerts } from "@/server/billing/budget";
import { serverConnectorViews } from "@/server/connectors/registry";
import { parseConfig } from "@/server/config";
import { createSmtpSender, emailErrorMessage, EmailError, getEmailSender, type MailTransport } from "@/server/email/mailer";
import { adminEmails, budgetAlertNotifier, notifyAdmins } from "@/server/email/notify";
import { budgetAlertEmail, newInquiryEmail } from "@/server/email/templates";
import { cleanupFixtures, createBusinessFixture, serviceDb, type BusinessFixture } from "../support/db";
import { messagesOf, send, testConfig } from "../support/engine";

/** Aufgabe 46: E-Mail an Inhaber·innen – Versand, Fehlerarten, Budgetwarnung, neue Anfrage. */

let a: BusinessFixture;
const db = () => serviceDb() as never;
const smtp = { host: "smtp.example.test", port: 587, secure: false, user: "u", password: "p", from: "Tresen AI <hallo@example.test>" };
const connected = { ...testConfig(), mode: "connected" as const, isDemo: false, baseUrl: "https://app.example.test", smtp };

function recordingTransport(fail?: { code?: string; responseCode?: number }) {
  const sent: { from: string; to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }[] = [];
  const transport: MailTransport = {
    async sendMail(o) {
      if (fail) throw Object.assign(new Error("550 5.1.1 <geheim@example.test> user unknown"), fail);
      sent.push(o);
      return { messageId: "<1@example.test>" };
    },
  };
  return { transport, sent };
}

beforeAll(async () => {
  a = await createBusinessFixture("mail");
  await serviceDb().from("businesses").update({ branch_code: "handwerk" }).eq("id", a.businessId).throwOnError();
});
afterAll(async () => {
  await serviceDb().from("business_subscriptions").delete().eq("business_id", a.businessId);
  await serviceDb().from("billing_accounts").delete().eq("owner_user_id", a.ownerId);
  await cleanupFixtures();
});

describe("Versand", () => {
  it("jede Person einzeln, als automatisch gekennzeichnet; ungültige Adressen und Zeilenumbrüche im Betreff werden entschärft", async () => {
    const t = recordingTransport();
    await createSmtpSender(smtp, t.transport).send({ to: ["a@example.test", "kaputt", "b@example.test"], subject: "Hallo\r\nBcc: boese@example.test", text: "Text" });
    expect(t.sent.map((m) => m.to)).toEqual(["a@example.test", "b@example.test"]);
    expect(t.sent[0]).toMatchObject({ from: "Tresen AI <hallo@example.test>", subject: "Hallo Bcc: boese@example.test", headers: { "Auto-Submitted": "auto-generated" } });
  });

  it.each([
    [{ code: "EAUTH", responseCode: 535 }, "auth", /Anmeldung ab/],
    [{ code: "ETIMEDOUT" }, "timeout", /nicht erreichbar/],
    [{ code: "ECONNREFUSED" }, "network", /nicht erreichbar/],
    [{ code: "EENVELOPE", responseCode: 550 }, "rejected", /abgelehnt/],
    [{}, "unknown", /konnte nicht gesendet werden/],
  ])("Fehler %j → Art %s mit einem verständlichen Satz, ohne Serverantwort", async (fail, kind, sentence) => {
    const t = recordingTransport(fail);
    const error = await createSmtpSender(smtp, t.transport).send({ to: ["a@example.test"], subject: "x", text: "y" }).catch((e) => e);
    expect(error).toBeInstanceOf(EmailError);
    expect((error as EmailError).kind).toBe(kind);
    expect(emailErrorMessage(error)).toMatch(sentence);
    expect(`${(error as Error).message} ${emailErrorMessage(error)}`).not.toContain("geheim@example.test");
  });

  it("ohne SMTP oder im Demo-Modus gibt es keinen Versender – und die Karte „Verbindungen“ sagt das offen", () => {
    expect(getEmailSender(testConfig())).toBeNull();
    expect(getEmailSender({ ...connected, smtp: undefined })).toBeNull();
    expect(getEmailSender(connected)?.name).toBe("smtp");
    const view = (c: Parameters<typeof serverConnectorViews>[0]) => serverConnectorViews(c).find((v) => v.key === "email")!;
    expect(view(testConfig())).toMatchObject({ state: "not_connected", detail: "Demo: Es werden keine E-Mails verschickt." });
    expect(view({ ...connected, smtp: undefined }).detail).toMatch(/richten wir gerade ein/);
    expect(view(connected)).toMatchObject({ state: "connected" });
    expect(JSON.stringify(view(connected))).not.toContain("smtp.example.test");
  });
});

describe("Konfiguration", () => {
  const base = {
    APP_MODE: "demo",
    APP_BASE_URL: "https://app.example.test",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    SUPABASE_SECRET_KEY: "sb_secret_xxxxxxxxxxxxxxxxxxxxxxxx",
  };
  it("SMTP ist optional; mit Host sind Absender und vollständige Anmeldung Pflicht", () => {
    const none = parseConfig(base, "development");
    expect(none.ok && none.config.smtp).toBeUndefined();
    const missingFrom = parseConfig({ ...base, SMTP_HOST: "smtp.example.test" }, "development");
    expect(missingFrom.ok).toBe(false);
    expect(!missingFrom.ok && missingFrom.problems.join(" ")).toMatch(/SMTP_FROM/);
    const halfAuth = parseConfig({ ...base, SMTP_HOST: "smtp.example.test", SMTP_FROM: "hallo@example.test", SMTP_USER: "u" }, "development");
    expect(!halfAuth.ok && halfAuth.problems.join(" ")).toMatch(/SMTP_PASSWORD/);
    const ok = parseConfig({ ...base, SMTP_HOST: "smtp.example.test", SMTP_PORT: "465", SMTP_FROM: "Tresen AI <hallo@example.test>", SMTP_USER: "u", SMTP_PASSWORD: "p" }, "development");
    expect(ok.ok && ok.config.smtp).toEqual({ host: "smtp.example.test", port: 465, secure: true, user: "u", password: "p", from: "Tresen AI <hallo@example.test>" });
  });
});

describe("Vorlagen", () => {
  it("Budgetwarnung: Betreff ohne Betriebsdaten, Zahlen im Text, ein Link; Antworten laufen immer weiter", () => {
    const m = budgetAlertEmail({ to: ["a@example.test"], businessName: "Salon <b>Test</b>", threshold: 80, spentEur: 48.5, budgetEur: 60, marketingAllowed: true, baseUrl: "https://app.example.test" });
    expect(m.subject).toBe("Tresen AI: 80 % des Nutzungsbudgets verbraucht");
    // Intl setzt ein geschütztes Leerzeichen vor das Euro-Zeichen
    expect(m.text).toMatch(/48,50\s€ von 60,00\s€/);
    expect(m.text).toContain("Antworten an deine Kund·innen laufen in jedem Fall weiter.");
    expect(m.text).toContain("https://app.example.test/einstellungen#tarif");
    // HTML ist maskiert
    expect(m.html).toContain("Salon &lt;b&gt;Test&lt;/b&gt;");
    expect(m.html).not.toContain("<b>Test</b>");
    const full = budgetAlertEmail({ to: [], businessName: "S", threshold: 100, spentEur: 61, budgetEur: 60, marketingAllowed: false, baseUrl: "https://x.test" });
    expect(full.subject).toBe("Tresen AI: Nutzungsbudget aufgebraucht");
    expect(full.text).toMatch(/Werbe-Nachrichten sind bis zum Monatsende pausiert/);
  });

  it("Neue Anfrage: ohne Namen, Kontaktdaten oder Anliegen", () => {
    const m = newInquiryEmail({ to: ["a@example.test"], businessName: "Meister Klein", assistantName: "Tresa", openCount: 3, baseUrl: "https://app.example.test" });
    expect(m.subject).toBe("Tresen AI: Neue Anfrage");
    expect(m.text).toContain("Insgesamt warten 3 Anfragen auf dich.");
    expect(m.text).toContain("https://app.example.test/termine");
  });
});

describe("Anlässe", () => {
  it("Empfänger sind Inhaber·in und Admins – nicht die Team-Rolle", async () => {
    expect(await adminEmails(db(), a.businessId)).toEqual([a.ownerEmail]);
  });

  it("Budgetwarnung: je neu erreichter Schwelle genau eine E-Mail; Versandfehler verhindern die Warnung nicht", async () => {
    const { data: account } = await serviceDb().from("billing_accounts").insert({ owner_user_id: a.ownerId, name: "Test Mail" }).select("id").single().throwOnError();
    await serviceDb().from("business_subscriptions").insert({ business_id: a.businessId, billing_account_id: account!.id, plan_code: "start", status: "active" }).throwOnError();
    await serviceDb().from("usage_events").insert({ business_id: a.businessId, kind: "whatsapp_template", units: 1, cost_eur: 50 }).throwOnError();
    const now = new Date();
    const billing = await getBusinessBilling(db(), a.businessId, now);
    expect(billing.budget.thresholds).toEqual([80]);

    const t = recordingTransport();
    const sender = createSmtpSender(smtp, t.transport);
    expect(await recordBudgetAlerts(db(), a.businessId, billing, budgetAlertNotifier(db(), connected, a.businessId, billing, sender))).toBe(1);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ to: a.ownerEmail, subject: "Tresen AI: 80 % des Nutzungsbudgets verbraucht" });
    // zweiter Lauf: Warnung existiert → keine weitere E-Mail
    expect(await recordBudgetAlerts(db(), a.businessId, billing, budgetAlertNotifier(db(), connected, a.businessId, billing, sender))).toBe(0);
    expect(t.sent).toHaveLength(1);

    // 100 % erreicht, der Mailserver lehnt ab → Warnung trotzdem angelegt, Fehler im Audit-Log ohne Adressen
    await serviceDb().from("usage_events").insert({ business_id: a.businessId, kind: "whatsapp_template", units: 1, cost_eur: 15 }).throwOnError();
    const over = await getBusinessBilling(db(), a.businessId, now);
    const broken = createSmtpSender(smtp, recordingTransport({ code: "EAUTH" }).transport);
    expect(await recordBudgetAlerts(db(), a.businessId, over, budgetAlertNotifier(db(), connected, a.businessId, over, broken))).toBe(1);
    const { data: alerts } = await serviceDb().from("budget_alerts").select("threshold_percent").eq("business_id", a.businessId).order("threshold_percent");
    expect(alerts!.map((x) => x.threshold_percent)).toEqual([80, 100]);
    const { data: audit } = await serviceDb().from("audit_events").select("action, details").eq("business_id", a.businessId).like("action", "email.%").order("created_at");
    expect(audit).toEqual([
      { action: "email.sent", details: { kind: "budget_80", recipients: 1 } },
      { action: "email.failed", details: { kind: "budget_100", reason: "Der E-Mail-Server lehnt die Anmeldung ab. Bitte SMTP-Zugangsdaten prüfen." } },
    ]);
    expect(JSON.stringify(audit)).not.toContain(a.ownerEmail);
  });

  it("ohne Versender: übersprungen, kein Fehler", async () => {
    expect(await notifyAdmins(db(), testConfig(), a.businessId, "x", (to) => ({ to, subject: "s", text: "t" }), null)).toBe("skipped");
  });

  it("Neue Anfrage im Chat: Demo/ohne SMTP stört den Ablauf nicht – die Anfrage entsteht", async () => {
    const svc = serviceDb();
    const { data: c } = await svc.from("contacts").insert({ business_id: a.businessId, display_name: "Paula Beispiel", phone: "+4915100000077", source: "whatsapp_link" }).select("id").single().throwOnError();
    const { data: conv } = await svc.from("conversations").insert({ business_id: a.businessId, contact_id: c!.id }).select("id").single().throwOnError();
    expect(await send(a.businessId, conv!.id, "Bei uns tropft die Dusche im Obergeschoss.")).toBe("replied");
    expect((await messagesOf(conv!.id)).at(-1)!.body).toMatch(/an unser Team weitergegeben/);
    expect((await svc.from("inquiries").select("id").eq("contact_id", c!.id)).data).toHaveLength(1);
  });
});
