import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { channelForSource } from "@/domain/labels";
import { modelCallCostEur } from "@/domain/pricing";
import { berlinToUtc } from "@/lib/time";
import { DEMO_ACCOUNTS } from "@/domain/channels";
import { BRANCH_DEMO_IDS, seedBranchDemos } from "./branch-demos";

/** Beispielwerte für die Demo (Größenordnung Claude Haiku). */
const DEMO_TOKENS_PER_REPLY = 1800;
const DEMO_EUR_PER_1K_TOKENS = 0.002;
import {
  APPOINTMENTS,
  AVAILABILITY,
  CONTACTS,
  DEMO_STAFF,
  DEMO_BUSINESS,
  DEMO_BUSINESS_2,
  DEMO_BUSINESS_ID,
  BUSINESS_2_CONTACT,
  BUSINESS_2_KNOWLEDGE,
  BUSINESS_2_TRAINERS,
  INACTIVE_MEMBERS,
  KNOWLEDGE,
  SERVICES,
  TRAINERS,
  resolveBookingDay,
  seedToday,
} from "./seed-data";

type ServiceDb = SupabaseClient<Database>;

/** Fiktive Account-ID der Demo-Team-Inbox (keine echte Chatwoot-Instanz) */
const DEMO_CHATWOOT_ACCOUNT_ID = 990001;

function must<R extends { data: unknown; error: { message: string } | null }>(
  res: R,
  what: string,
): NonNullable<R["data"]> {
  if (res.error) throw new Error(`Seed fehlgeschlagen (${what}): ${res.error.message}`);
  return res.data as NonNullable<R["data"]>;
}

async function ensureStaffUser(db: ServiceDb, email: string, password: string | undefined): Promise<string> {
  // Ein Projekt für Demo und Echtbetrieb: alle Seiten durchsuchen, nur die Demo-Adresse anfassen
  let existing: { id: string } | undefined;
  for (let page = 1; page <= 50 && !existing; page++) {
    const list = must(await db.auth.admin.listUsers({ page, perPage: 1000 }), "listUsers");
    existing = list.users.find((u) => u.email === email);
    if (list.users.length < 1000) break;
  }
  if (existing) {
    if (password) must(await db.auth.admin.updateUserById(existing.id, { password }), "updateUser");
    return existing.id;
  }
  if (!password) throw new Error("Seed fehlgeschlagen: Demo-Konto fehlt und kein Passwort angegeben");
  const created = must(
    await db.auth.admin.createUser({ email, password, email_confirm: true }),
    "createUser",
  );
  if (!created.user) throw new Error("Seed fehlgeschlagen (createUser)");
  return created.user.id;
}

/**
 * Setzt das Demo-Studio vollständig zurück und legt fiktive Daten relativ zu `now` an.
 * Erfordert einen Service-Client (umgeht RLS) – nur aus Seed-Skript oder geprüfter Demo-Aktion aufrufen.
 */
export async function applyDemoSeed(db: ServiceDb, opts: { now: Date; staffPassword?: string }) {
  const { now, staffPassword } = opts;
  const today = seedToday(now);

  must(await db.from("businesses").delete().in("id", [DEMO_BUSINESS.id, DEMO_BUSINESS_2.id, ...BRANCH_DEMO_IDS]), "reset businesses");
  for (const st of [DEMO_BUSINESS, DEMO_BUSINESS_2]) {
    must(
      await db.from("businesses").insert({
        is_demo: true,
        id: st.id,
        name: st.name,
        slug: st.slug,
        assistant_name: st.assistantName,
        address_form: st.addressForm,
      }),
      "business",
    );
  }

  const staffIds = new Map<string, string>();
  for (const s of DEMO_STAFF) {
    const userId = await ensureStaffUser(db, s.email, staffPassword);
    staffIds.set(s.email, userId);
    for (const businessId of s.businesses) {
      must(
        await db.from("staff_memberships").insert({
          business_id: businessId,
          user_id: userId,
          role: s.role,
          display_name: s.displayName,
        }),
        "membership",
      );
    }
  }

  await seedSecondBusiness(db, now);
  const billingAccountId = await seedBilling(db, now, staffIds.get(DEMO_STAFF[0].email) ?? null);
  await seedBranchDemos(db, { now, ownerId: staffIds.get(DEMO_STAFF[0].email) ?? null, billingAccountId });

  const resources = must(
    await db
      .from("resources")
      .insert(TRAINERS.map((t) => ({ business_id: DEMO_BUSINESS_ID, name: t.name, color: t.color })))
      .select("id, name"),
    "resources",
  );
  const resourceId = (key: string) => resources.find((t) => t.name === TRAINERS.find((x) => x.key === key)!.name)!.id;

  const services = must(
    await db
      .from("services")
      .insert(SERVICES.map((s, i) => ({ business_id: DEMO_BUSINESS_ID, code: s.code, name: s.name, duration_minutes: s.duration, sort: i })))
      .select("id, code"),
    "services",
  );
  const serviceId = (code: string) => services.find((s) => s.code === code)!.id;

  must(
    await db.from("availability").insert(
      AVAILABILITY.flatMap((a) =>
        a.weekdays.map((weekday) => ({
          business_id: DEMO_BUSINESS_ID,
          resource_id: resourceId(a.resource),
          weekday,
          start_time: a.start,
          end_time: a.end,
        })),
      ),
    ),
    "availability",
  );

  must(
    await db
      .from("knowledge_items")
      .insert(KNOWLEDGE.map((k, i) => ({ business_id: DEMO_BUSINESS_ID, key: k.key, title: k.title, content: k.content, sort: i }))),
    "knowledge",
  );

  // Kanäle passend zu den Seed-Gesprächen (WhatsApp, Instagram, Website-Chat) – fiktive Konten, keine echte Inbox
  must(
    await db.from("chatwoot_links").insert({
      business_id: DEMO_BUSINESS_ID,
      account_id: DEMO_CHATWOOT_ACCOUNT_ID,
      webhook_token_hash: createHash("sha256").update(`demo-webhook:${randomUUID()}`).digest("hex"),
      connected_channels: ["whatsapp", "instagram", "web"],
      channel_accounts: {
        whatsapp: { label: DEMO_ACCOUNTS.whatsapp, inbox_id: null },
        instagram: { label: DEMO_ACCOUNTS.instagram, inbox_id: null },
        web: { label: DEMO_ACCOUNTS.web, inbox_id: null },
      },
      web_widget_token: "demoNordWebsiteChat01",
      web_live_at: new Date(now.getTime() - 20 * 86_400_000).toISOString(),
    }),
    "channels",
  );

  const contactIds = new Map<string, string>();
  for (const c of CONTACTS) {
    const contact = must(
      await db
        .from("contacts")
        .insert({
          business_id: DEMO_BUSINESS_ID,
          display_name: c.name,
          phone: c.phone,
          source: c.source,
          lifecycle: c.lifecycle,
          notes: c.notes,
          created_at: new Date(now.getTime() - (c.conversation?.startedMinutesAgo ?? 60) * 60_000).toISOString(),
        })
        .select("id")
        .single(),
      "contact",
    );
    contactIds.set(c.key, contact.id);

    let conversationId: string | undefined;
    if (c.conversation) {
      const conv = c.conversation;
      const started = now.getTime() - conv.startedMinutesAgo * 60_000;
      const step = Math.min(60_000, (conv.startedMinutesAgo * 60_000) / (conv.messages.length + 1));
      const lastAt = new Date(started + step * conv.messages.length).toISOString();
      const row = must(
        await db
          .from("conversations")
          .insert({
            business_id: DEMO_BUSINESS_ID,
            contact_id: contact.id,
            channel: channelForSource(c.source),
            status: conv.status,
            assigned_user_id: conv.assignedTo ? staffIds.get(conv.assignedTo) : null,
            handoff_reason: conv.handoffReason ?? null,
            ai_epoch: conv.status === "ai_active" ? 0 : 1,
            last_message_at: lastAt,
            created_at: new Date(started).toISOString(),
          })
          .select("id")
          .single(),
        "conversation",
      );
      conversationId = row.id;
      must(
        await db.from("messages").insert(
          conv.messages.map((m, i) => ({
            business_id: DEMO_BUSINESS_ID,
            conversation_id: row.id,
            role: m.role,
            body: m.body,
            author_user_id: m.staff ? staffIds.get(m.staff) : null,
            created_at: new Date(started + step * (i + 1)).toISOString(),
          })),
        ),
        "messages",
      );
    }

    if (c.membership) {
      const sentAt = new Date(now.getTime() - c.membership.sentDaysAgo * 86_400_000 - 30 * 60_000);
      must(
        await db.from("membership_flows").insert({
          business_id: DEMO_BUSINESS_ID,
          contact_id: contact.id,
          conversation_id: conversationId ?? null,
          status: c.membership.status,
          plan_code: c.membership.plan,
          link_sent_at: sentAt.toISOString(),
          completed_at: c.membership.status === "completed" ? new Date(sentAt.getTime() + 3_600_000).toISOString() : null,
        }),
        "membership_flow",
      );
    }

    for (const p of c.permissions ?? []) {
      must(
        await db.from("communication_permissions").insert({
          business_id: DEMO_BUSINESS_ID,
          contact_id: contact.id,
          kind: p.kind,
          status: p.status,
          source: p.source,
        }),
        "permission",
      );
    }

    if (c.followup && conversationId) {
      must(
        await db.from("scheduled_followups").insert({
          business_id: DEMO_BUSINESS_ID,
          contact_id: contact.id,
          conversation_id: conversationId,
          kind: "membership_reminder",
          due_at: new Date(now.getTime() + c.followup.dueInHours * 3_600_000).toISOString(),
        }),
        "followup",
      );
    }
  }

  for (const a of APPOINTMENTS) {
    const ymd = resolveBookingDay(today, a.resource, a.dayOffset, a.time, a.service);
    const start = berlinToUtc(ymd, a.time);
    const duration = SERVICES.find((s) => s.code === a.service)!.duration;
    must(
      await db.from("bookings").insert({
        business_id: DEMO_BUSINESS_ID,
        resource_id: resourceId(a.resource),
        contact_id: contactIds.get(a.contact)!,
        service_id: serviceId(a.service),
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + duration * 60_000).toISOString(),
        idempotency_key: `seed:${a.contact}:${a.resource}:${ymd}`,
        created_by: "staff",
      }),
      "booking",
    );
  }

  await seedUsage(db);

  must(
    await db.from("audit_events").insert({
      business_id: DEMO_BUSINESS_ID,
      actor_type: "system",
      action: "demo.seeded",
      details: { contacts: CONTACTS.length },
    }),
    "audit",
  );

  return { businessId: DEMO_BUSINESS_ID, contacts: CONTACTS.length };
}

/** Zweites Demo-Studio: wenige Daten, eigene Stimme (Sie-Form) – nur zur Sichtbarkeit der Mandantentrennung. */
async function seedSecondBusiness(db: ServiceDb, now: Date) {
  const businessId = DEMO_BUSINESS_2.id;
  const resources = must(
    await db
      .from("resources")
      .insert(BUSINESS_2_TRAINERS.map((t) => ({ business_id: businessId, name: t.name, color: t.color })))
      .select("id"),
    "resources (2)",
  );
  must(
    await db.from("services").insert(
      SERVICES.filter((s) => s.code !== "personal_training").map((s, i) => ({
        business_id: businessId,
        code: s.code,
        name: s.name,
        duration_minutes: s.duration,
        sort: i,
      })),
    ),
    "services (2)",
  );
  must(
    await db.from("availability").insert(
      [1, 2, 3, 4, 5, 6].map((weekday) => ({
        business_id: businessId,
        resource_id: resources[0].id,
        weekday,
        start_time: "09:00",
        end_time: "18:00",
      })),
    ),
    "availability (2)",
  );
  must(
    await db
      .from("knowledge_items")
      .insert(BUSINESS_2_KNOWLEDGE.map((k, i) => ({ business_id: businessId, key: k.key, title: k.title, content: k.content, sort: i }))),
    "knowledge (2)",
  );
  const contact = must(
    await db
      .from("contacts")
      .insert({ business_id: businessId, display_name: BUSINESS_2_CONTACT.name, phone: BUSINESS_2_CONTACT.phone, source: "website" })
      .select("id")
      .single(),
    "contact (2)",
  );
  const started = now.getTime() - 30 * 60_000;
  const conv = must(
    await db
      .from("conversations")
      .insert({
        business_id: businessId,
        contact_id: contact.id,
        channel: "web",
        status: "ai_active",
        last_message_at: new Date(started + 120_000).toISOString(),
        created_at: new Date(started).toISOString(),
      })
      .select("id")
      .single(),
    "conversation (2)",
  );
  must(
    await db.from("messages").insert([
      { business_id: businessId, conversation_id: conv.id, role: "customer", body: BUSINESS_2_CONTACT.question, created_at: new Date(started + 60_000).toISOString() },
      { business_id: businessId, conversation_id: conv.id, role: "assistant", body: BUSINESS_2_CONTACT.answer, created_at: new Date(started + 120_000).toISOString() },
    ]),
    "messages (2)",
  );
}

/** Abos (Kette: Nord = Pro, Süd = Start), Vorlage, inaktive Mitglieder mit Einwilligung, Nutzungskosten. */
async function seedBilling(db: ServiceDb, now: Date, ownerId: string | null): Promise<string> {
  // Rückgabe: Abrechnungskonto der Demo-Kette (auch für die Branchen-Demos)
  // nur das Abrechnungskonto der Demo-Kette (Name UND Demo-Inhaber·in) – nie ein echtes Konto
  let resetBilling = db.from("billing_accounts").delete().eq("name", "Demo-Kette (fiktiv)");
  resetBilling = ownerId ? resetBilling.eq("owner_user_id", ownerId) : resetBilling.is("owner_user_id", null);
  must(await resetBilling, "reset billing");
  const account = must(
    await db.from("billing_accounts").insert({ name: "Demo-Kette (fiktiv)", owner_user_id: ownerId }).select("id").single(),
    "billing account",
  );
  must(
    await db.from("business_subscriptions").insert([
      { business_id: DEMO_BUSINESS.id, billing_account_id: account.id, plan_code: "pro", status: "active" },
      { business_id: DEMO_BUSINESS_2.id, billing_account_id: account.id, plan_code: "start", status: "active" },
    ]),
    "subscriptions",
  );
  must(
    await db.from("message_templates").insert({
      business_id: DEMO_BUSINESS.id,
      name: "reaktivierung_herbst",
      category: "marketing",
      status: "approved",
      body: "Hallo {{1}}, wir vermissen dich im Demo-Studio Nord! Lust auf ein kostenloses Wiedereinstiegstraining? Antworte einfach hier. Keine Nachrichten mehr? Antworte mit STOPP.",
    }),
    "template",
  );
  const inactive = INACTIVE_MEMBERS.map((m, i) => ({
    business_id: DEMO_BUSINESS.id,
    display_name: m.name,
    phone: `+4930231250${50 + i}`,
    source: "import" as const,
    lifecycle: "member" as const,
    last_visit_at: new Date(now.getTime() - m.daysAgo * 86_400_000).toISOString(),
  }));
  const created = must(await db.from("contacts").insert(inactive).select("id, display_name"), "inactive members");
  must(
    await db.from("communication_permissions").insert(
      created
        .filter((c) => INACTIVE_MEMBERS.find((m) => m.name === c.display_name)?.consent)
        .map((c) => ({
          business_id: DEMO_BUSINESS.id,
          contact_id: c.id,
          kind: "marketing",
          status: "granted",
          source: "import",
          consent_note: "Demo-Import (fiktiv)",
          consent_at: new Date(now.getTime() - 400 * 86_400_000).toISOString(),
        })),
    ),
    "marketing consent",
  );
  return account.id;
}

/** Nutzung erst nach den Gesprächen anlegen (abgeleitet aus den Assistenz-Antworten). */
async function seedUsage(db: ServiceDb) {
  // Nutzung passend zu den Seed-Gesprächen: ein Modellaufruf je Assistenz-Antwort (Beispielpreis),
  // keine Werbe-Vorlagen (es gibt keine gesendete Kampagne). So stimmen Budget, Kosten und Kennzahlen überein.
  const { data: replies } = await db
    .from("messages")
    .select("created_at")
    .eq("business_id", DEMO_BUSINESS.id)
    .eq("role", "assistant");
  const usage = (replies ?? []).map((m) => ({
    business_id: DEMO_BUSINESS.id,
    kind: "model_call" as const,
    units: DEMO_TOKENS_PER_REPLY,
    cost_eur: modelCallCostEur(DEMO_TOKENS_PER_REPLY, DEMO_EUR_PER_1K_TOKENS),
    created_at: m.created_at,
  }));
  if (usage.length) must(await db.from("usage_events").insert(usage), "usage");
}
