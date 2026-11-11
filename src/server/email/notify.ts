import "server-only";
import type { AppConfig } from "@/server/config";
import type { Db } from "@/server/supabase/clients";
import { emailErrorMessage, getEmailSender, type EmailMessage, type EmailSender } from "./mailer";
import { budgetAlertEmail } from "./templates";

/** E-Mail-Adressen von Inhaber·in und Admins eines Betriebs (aus Supabase Auth, nie aus Nutzereingaben). */
export async function adminEmails(db: Db, businessId: string): Promise<string[]> {
  const { data } = await db.from("staff_memberships").select("user_id").eq("business_id", businessId).in("role", ["owner", "admin"]).limit(20);
  const emails: string[] = [];
  for (const m of data ?? []) {
    const { data: u } = await db.auth.admin.getUserById(m.user_id);
    if (u?.user?.email) emails.push(u.user.email);
  }
  return [...new Set(emails)];
}

export type NotifyOutcome = "sent" | "skipped" | "failed";

/**
 * Sendet eine Benachrichtigung an Inhaber·in/Admins. Ein Fehler beim Versand bricht den Anlass nie ab
 * (die Anfrage ist gespeichert, die Warnung steht in der App); er wird im Audit-Log festgehalten –
 * mit der Art der Nachricht, ohne Adressen.
 */
export async function notifyAdmins(
  db: Db,
  config: AppConfig,
  businessId: string,
  kind: string,
  build: (to: string[]) => EmailMessage,
  sender: EmailSender | null = getEmailSender(config),
): Promise<NotifyOutcome> {
  if (!sender) return "skipped";
  const to = await adminEmails(db, businessId);
  if (to.length === 0) return "skipped";
  try {
    await sender.send(build(to));
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "system", action: "email.sent", details: { kind, recipients: to.length } });
    return "sent";
  } catch (e) {
    await db.from("audit_events").insert({ business_id: businessId, actor_type: "system", action: "email.failed", details: { kind, reason: emailErrorMessage(e) } });
    return "failed";
  }
}

/**
 * Für `recordBudgetAlerts`: schickt je NEU erreichter Schwelle genau eine E-Mail an Inhaber·in/Admins.
 * Wird von allen Stellen genutzt, die Warnungen anlegen (Scheduler, Kampagnenlauf) – so geht keine verloren.
 */
export function budgetAlertNotifier(
  db: Db,
  config: AppConfig,
  businessId: string,
  billing: { budget: { spentEur: number; budgetEur: number; marketingAllowed: boolean } },
  sender?: EmailSender | null,
) {
  return async (threshold: number): Promise<NotifyOutcome> => {
    const { data: business } = await db.from("businesses").select("name").eq("id", businessId).maybeSingle();
    return notifyAdmins(
      db,
      config,
      businessId,
      `budget_${threshold}`,
      (to) =>
        budgetAlertEmail({
          to,
          businessName: business?.name ?? "deinen Betrieb",
          threshold,
          spentEur: billing.budget.spentEur,
          budgetEur: billing.budget.budgetEur,
          marketingAllowed: billing.budget.marketingAllowed,
          baseUrl: config.baseUrl,
        }),
      sender === undefined ? getEmailSender(config) : sender,
    );
  };
}
