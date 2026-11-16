import "server-only";
import type Stripe from "stripe";
import { getStripe } from "@/server/billing/stripe";
import { scoped, type BusinessScope } from "@/server/business-scope";
import type { AppConfig } from "@/server/config";
import { getEmailSender, type EmailSender } from "@/server/email/mailer";
import { deletionCompletedEmail, deletionRequestedEmail } from "@/server/email/templates";
import { log } from "@/server/log";
import type { Db } from "@/server/supabase/clients";

/** Frist bis zur endgültigen Löschung – so lange lässt sie sich zurücknehmen. */
export const DELETION_GRACE_DAYS = 30;
const DAY = 24 * 3_600_000;

export class DeletionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeletionError";
  }
}

type Deps = { stripe?: Stripe | null; mailer?: EmailSender | null };

async function subscriptionId(db: Db, businessId: string): Promise<string | null> {
  const { data } = await db.from("business_subscriptions").select("stripe_subscription_id").eq("business_id", businessId).maybeSingle();
  return data?.stripe_subscription_id ?? null;
}

async function ownerEmails(db: Db, businessId: string): Promise<{ userIds: string[]; emails: string[] }> {
  const { data: owners } = await db.from("staff_memberships").select("user_id").eq("business_id", businessId).eq("role", "owner");
  const userIds = (owners ?? []).map((o) => o.user_id);
  const emails: string[] = [];
  for (const id of userIds) {
    const { data } = await db.auth.admin.getUserById(id);
    if (data?.user?.email) emails.push(data.user.email);
  }
  return { userIds, emails };
}

async function sendQuietly(mailer: EmailSender | null | undefined, message: Parameters<EmailSender["send"]>[0]) {
  if (!mailer || !message.to.length) return;
  try {
    await mailer.send(message);
  } catch (e) {
    log.warn("account.deletion_mail_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
  }
}

/**
 * Löschung beauftragen: Frist 30 Tage, Abo endet zum Ende des bezahlten Zeitraums (Stripe: cancel_at_period_end),
 * Eintrag im Protokoll, E-Mail an die Inhaber·innen. Aufrufer prüft vorher Rolle (nur Inhaber·in) und Demo.
 */
export async function requestBusinessDeletion(
  db: Db,
  config: AppConfig,
  input: { businessId: string; userId: string; now?: Date },
  deps: Deps = {},
): Promise<{ purgeAfter: Date }> {
  const now = input.now ?? new Date();
  // Gesperrt ist die Löschung nur in der öffentlichen Demo (prüft der Aufrufer); der Planer löscht je Instanz nur ihre Betriebe
  const { data: business } = await db.from("businesses").select("name").eq("id", input.businessId).single();
  if (!business) throw new DeletionError("Betrieb nicht gefunden.");
  const { data: open } = await db.from("business_deletions").select("id").eq("business_id", input.businessId).is("cancelled_at", null).is("purged_at", null).maybeSingle();
  if (open) throw new DeletionError("Die Löschung ist bereits beauftragt.");

  const stripe = deps.stripe === undefined ? getStripe(config) : deps.stripe;
  const sub = await subscriptionId(db, input.businessId);
  if (sub && stripe) {
    try {
      await stripe.subscriptions.update(sub, { cancel_at_period_end: true });
    } catch {
      throw new DeletionError("Das Abo ließ sich gerade nicht kündigen. Bitte versuch es in ein paar Minuten noch einmal.");
    }
  }

  const purgeAfter = new Date(now.getTime() + DELETION_GRACE_DAYS * DAY);
  const { error } = await db.from("business_deletions").insert({
    business_id: input.businessId,
    business_name: business.name,
    requested_by: input.userId,
    requested_at: now.toISOString(),
    purge_after: purgeAfter.toISOString(),
  });
  if (error) throw new DeletionError("Die Löschung ist bereits beauftragt.");
  await db.from("audit_events").insert({
    business_id: input.businessId,
    actor_type: "staff",
    actor_user_id: input.userId,
    action: "business.deletion_requested",
    details: { purge_after: purgeAfter.toISOString(), subscription_cancelled: Boolean(sub && stripe) },
  });
  const { emails } = await ownerEmails(db, input.businessId);
  await sendQuietly(deps.mailer === undefined ? getEmailSender(config) : deps.mailer, deletionRequestedEmail({ to: emails, businessName: business.name, purgeAfter, baseUrl: config.baseUrl }));
  return { purgeAfter };
}

/** Löschung zurücknehmen (innerhalb der Frist): Abo läuft weiter wie zuvor. */
export async function cancelBusinessDeletion(db: Db, config: AppConfig, input: { businessId: string; userId: string; now?: Date }, deps: Deps = {}): Promise<void> {
  const now = input.now ?? new Date();
  const { data: open } = await db
    .from("business_deletions")
    .select("id")
    .eq("business_id", input.businessId)
    .is("cancelled_at", null)
    .is("purged_at", null)
    .maybeSingle();
  if (!open) throw new DeletionError("Es ist keine Löschung beauftragt.");
  const stripe = deps.stripe === undefined ? getStripe(config) : deps.stripe;
  const sub = await subscriptionId(db, input.businessId);
  if (sub && stripe) {
    try {
      await stripe.subscriptions.update(sub, { cancel_at_period_end: false });
    } catch {
      throw new DeletionError("Das Abo ließ sich gerade nicht fortsetzen. Bitte versuch es in ein paar Minuten noch einmal.");
    }
  }
  await db.from("business_deletions").update({ cancelled_at: now.toISOString(), cancelled_by: input.userId }).eq("id", open.id).is("cancelled_at", null);
  await db.from("audit_events").insert({ business_id: input.businessId, actor_type: "staff", actor_user_id: input.userId, action: "business.deletion_cancelled", details: {} });
}

/**
 * Fällige Löschungen ausführen (Planer): Abo sofort beenden, Betrieb mit allen Daten löschen (Fremdschlüssel
 * mit ON DELETE CASCADE), Anmeldungen löschen, zu denen kein Betrieb mehr gehört, Inhaber·innen benachrichtigen.
 */
export async function purgeDueDeletions(db: Db, config: AppConfig, now: Date, scope: BusinessScope | null, deps: Deps = {}): Promise<Record<string, number>> {
  const total = { purged: 0, users_deleted: 0, failed: 0 };
  const { data: due, error } = await scoped(
    db.from("business_deletions").select("id, business_id, business_name").is("cancelled_at", null).is("purged_at", null).lte("purge_after", now.toISOString()),
    scope,
  ).limit(20);
  if (error) throw new Error("Löschaufträge konnten nicht gelesen werden");
  const stripe = deps.stripe === undefined ? getStripe(config) : deps.stripe;
  const mailer = deps.mailer === undefined ? getEmailSender(config) : deps.mailer;

  for (const d of due ?? []) {
    try {
      const sub = await subscriptionId(db, d.business_id);
      if (sub && stripe) {
        try {
          await stripe.subscriptions.cancel(sub);
        } catch (e) {
          // Schon beendet (zum Periodenende) ist kein Hindernis
          if ((e as { code?: string }).code !== "resource_missing") log.warn("account.deletion_stripe_cancel_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
        }
      }
      const { userIds, emails } = await ownerEmails(db, d.business_id);
      const { data: members } = await db.from("staff_memberships").select("user_id").eq("business_id", d.business_id);
      const memberIds = [...new Set((members ?? []).map((m) => m.user_id))];

      const { error: delError } = await db.from("businesses").delete().eq("id", d.business_id);
      if (delError) throw new Error("Betrieb konnte nicht gelöscht werden");

      // Anmeldungen ohne weiteren Betrieb löschen (Inhaber·in und Team)
      let deletedUsers = 0;
      const ownerDeleted = new Set<string>();
      for (const id of memberIds) {
        const { count } = await db.from("staff_memberships").select("business_id", { count: "exact", head: true }).eq("user_id", id);
        if ((count ?? 0) > 0) continue;
        const { error: userError } = await db.auth.admin.deleteUser(id);
        if (!userError) {
          deletedUsers++;
          if (userIds.includes(id)) ownerDeleted.add(id);
        }
      }
      await db.from("business_deletions").update({ purged_at: now.toISOString(), deleted_user_count: deletedUsers }).eq("id", d.id);
      await sendQuietly(mailer, deletionCompletedEmail({ to: emails, businessName: d.business_name, accountDeleted: ownerDeleted.size > 0 && ownerDeleted.size === userIds.length, baseUrl: config.baseUrl }));
      log.info("account.business_purged", { users_deleted: deletedUsers });
      total.purged++;
      total.users_deleted += deletedUsers;
    } catch (e) {
      log.error("account.business_purge_failed", { error: e instanceof Error ? e : new Error("unbekannt") });
      total.failed++;
    }
  }
  return total;
}

/** Offener Löschauftrag eines Betriebs (für den Hinweis in der App). */
export async function openDeletion(db: Db, businessId: string): Promise<{ purgeAfter: string; requestedAt: string } | null> {
  const { data } = await db.from("business_deletions").select("purge_after, requested_at").eq("business_id", businessId).is("cancelled_at", null).is("purged_at", null).maybeSingle();
  return data ? { purgeAfter: data.purge_after, requestedAt: data.requested_at } : null;
}
