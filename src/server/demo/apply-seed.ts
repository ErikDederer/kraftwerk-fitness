import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { berlinToUtc } from "@/lib/time";
import {
  APPOINTMENTS,
  AVAILABILITY,
  CONTACTS,
  DEMO_STAFF,
  DEMO_STUDIO,
  DEMO_STUDIO_2,
  DEMO_STUDIO_ID,
  STUDIO_2_CONTACT,
  STUDIO_2_KNOWLEDGE,
  STUDIO_2_TRAINERS,
  KNOWLEDGE,
  SERVICES,
  TRAINERS,
  resolveAppointmentDay,
  seedToday,
} from "./seed-data";

type ServiceDb = SupabaseClient<Database>;

function must<R extends { data: unknown; error: { message: string } | null }>(
  res: R,
  what: string,
): NonNullable<R["data"]> {
  if (res.error) throw new Error(`Seed fehlgeschlagen (${what}): ${res.error.message}`);
  return res.data as NonNullable<R["data"]>;
}

async function ensureStaffUser(db: ServiceDb, email: string, password: string | undefined): Promise<string> {
  const list = must(await db.auth.admin.listUsers({ page: 1, perPage: 200 }), "listUsers");
  const existing = list.users.find((u) => u.email === email);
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

  must(await db.from("studios").delete().in("id", [DEMO_STUDIO.id, DEMO_STUDIO_2.id]), "reset studios");
  for (const st of [DEMO_STUDIO, DEMO_STUDIO_2]) {
    must(
      await db.from("studios").insert({
        id: st.id,
        name: st.name,
        slug: st.slug,
        assistant_name: st.assistantName,
        address_form: st.addressForm,
      }),
      "studio",
    );
  }

  const staffIds = new Map<string, string>();
  for (const s of DEMO_STAFF) {
    const userId = await ensureStaffUser(db, s.email, staffPassword);
    staffIds.set(s.email, userId);
    for (const studioId of s.studios) {
      must(
        await db.from("staff_memberships").insert({
          studio_id: studioId,
          user_id: userId,
          role: s.role,
          display_name: s.displayName,
        }),
        "membership",
      );
    }
  }

  await seedSecondStudio(db, now);

  const trainers = must(
    await db
      .from("trainers")
      .insert(TRAINERS.map((t) => ({ studio_id: DEMO_STUDIO_ID, name: t.name, color: t.color })))
      .select("id, name"),
    "trainers",
  );
  const trainerId = (key: string) => trainers.find((t) => t.name === TRAINERS.find((x) => x.key === key)!.name)!.id;

  const services = must(
    await db
      .from("services")
      .insert(SERVICES.map((s) => ({ studio_id: DEMO_STUDIO_ID, code: s.code, name: s.name, duration_minutes: s.duration })))
      .select("id, code"),
    "services",
  );
  const serviceId = (code: string) => services.find((s) => s.code === code)!.id;

  must(
    await db.from("trainer_availability").insert(
      AVAILABILITY.flatMap((a) =>
        a.weekdays.map((weekday) => ({
          studio_id: DEMO_STUDIO_ID,
          trainer_id: trainerId(a.trainer),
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
      .insert(KNOWLEDGE.map((k, i) => ({ studio_id: DEMO_STUDIO_ID, key: k.key, title: k.title, content: k.content, sort: i }))),
    "knowledge",
  );

  const contactIds = new Map<string, string>();
  for (const c of CONTACTS) {
    const contact = must(
      await db
        .from("contacts")
        .insert({
          studio_id: DEMO_STUDIO_ID,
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
            studio_id: DEMO_STUDIO_ID,
            contact_id: contact.id,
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
            studio_id: DEMO_STUDIO_ID,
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
          studio_id: DEMO_STUDIO_ID,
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
          studio_id: DEMO_STUDIO_ID,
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
          studio_id: DEMO_STUDIO_ID,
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
    const ymd = resolveAppointmentDay(today, a.trainer, a.dayOffset, a.time, a.service);
    const start = berlinToUtc(ymd, a.time);
    const duration = SERVICES.find((s) => s.code === a.service)!.duration;
    must(
      await db.from("appointments").insert({
        studio_id: DEMO_STUDIO_ID,
        trainer_id: trainerId(a.trainer),
        contact_id: contactIds.get(a.contact)!,
        service_id: serviceId(a.service),
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + duration * 60_000).toISOString(),
        idempotency_key: `seed:${a.contact}:${a.trainer}:${ymd}`,
        created_by: "staff",
      }),
      "appointment",
    );
  }

  must(
    await db.from("audit_events").insert({
      studio_id: DEMO_STUDIO_ID,
      actor_type: "system",
      action: "demo.seeded",
      details: { contacts: CONTACTS.length },
    }),
    "audit",
  );

  return { studioId: DEMO_STUDIO_ID, contacts: CONTACTS.length };
}

/** Zweites Demo-Studio: wenige Daten, eigene Stimme (Sie-Form) – nur zur Sichtbarkeit der Mandantentrennung. */
async function seedSecondStudio(db: ServiceDb, now: Date) {
  const studioId = DEMO_STUDIO_2.id;
  const trainers = must(
    await db
      .from("trainers")
      .insert(STUDIO_2_TRAINERS.map((t) => ({ studio_id: studioId, name: t.name, color: t.color })))
      .select("id"),
    "trainers (2)",
  );
  must(
    await db.from("services").insert(
      SERVICES.filter((s) => s.code !== "personal_training").map((s) => ({
        studio_id: studioId,
        code: s.code,
        name: s.name,
        duration_minutes: s.duration,
      })),
    ),
    "services (2)",
  );
  must(
    await db.from("trainer_availability").insert(
      [1, 2, 3, 4, 5, 6].map((weekday) => ({
        studio_id: studioId,
        trainer_id: trainers[0].id,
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
      .insert(STUDIO_2_KNOWLEDGE.map((k, i) => ({ studio_id: studioId, key: k.key, title: k.title, content: k.content, sort: i }))),
    "knowledge (2)",
  );
  const contact = must(
    await db
      .from("contacts")
      .insert({ studio_id: studioId, display_name: STUDIO_2_CONTACT.name, phone: STUDIO_2_CONTACT.phone, source: "website" })
      .select("id")
      .single(),
    "contact (2)",
  );
  const started = now.getTime() - 30 * 60_000;
  const conv = must(
    await db
      .from("conversations")
      .insert({
        studio_id: studioId,
        contact_id: contact.id,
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
      { studio_id: studioId, conversation_id: conv.id, role: "customer", body: STUDIO_2_CONTACT.question, created_at: new Date(started + 60_000).toISOString() },
      { studio_id: studioId, conversation_id: conv.id, role: "assistant", body: STUDIO_2_CONTACT.answer, created_at: new Date(started + 120_000).toISOString() },
    ]),
    "messages (2)",
  );
}
