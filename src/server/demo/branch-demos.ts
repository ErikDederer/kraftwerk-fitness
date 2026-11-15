import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { parseBranchPackage } from "@/domain/branch-schema";
import { fillTemplate, questionnaireFor } from "@/domain/branches";
import { disclosure } from "@/domain/voice";
import { berlinYmd } from "@/lib/time";

type ServiceDb = SupabaseClient<Database>;

/**
 * Demo-Betriebe je Buchungsmodell (fiktiv). Inhalte kommen aus dem jeweiligen Branchenpaket:
 * Wissen = Beispielantworten des Fragebogens, Ressourcen und Leistungen = Startwerte des Pakets.
 * Die Inhaberin des Fitness-Demos ist überall Inhaberin → Betriebswechsel in der Sidebar.
 */
export const BRANCH_DEMOS = [
  {
    id: "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a11",
    branch: "friseur",
    name: "Demo-Salon Schnittpunkt",
    slug: "demo-salon-schnittpunkt",
    assistantName: "Tresa",
    contact: { name: "Mara Vogt", phone: "+4930231251101", question: "Was kostet bei euch ein Herrenschnitt?", topic: "pricing" },
    // Fiktive Namen statt „Stylist·in 1/2“ – in der Demo bucht man „bei Lena“
    resourceNames: ["Lena Hartmann", "Mira Yilmaz"],
  },
  {
    id: "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a12",
    branch: "restaurant",
    name: "Demo-Restaurant Lindenhof",
    slug: "demo-restaurant-lindenhof",
    assistantName: "Tresa",
    contact: { name: "Jana Peters", phone: "+4930231251201", question: "Sind Hunde bei euch erlaubt?", topic: "pets" },
  },
  {
    id: "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a13",
    branch: "hotel",
    name: "Demo-Hotel am See",
    slug: "demo-hotel-am-see",
    assistantName: "Tresa",
    contact: { name: "Henrik Albers", phone: "+4930231251301", question: "Wann ist bei euch Check-in?", topic: "check_in_out" },
  },
  {
    id: "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a14",
    branch: "handwerk",
    name: "Demo-Handwerk Meister Klein",
    slug: "demo-handwerk-meister-klein",
    assistantName: "Tresa",
    contact: { name: "Ole Brandt", phone: "+4930231251401", question: "Habt ihr einen Notdienst?", topic: "emergency" },
  },
] as const;

/** Öffnungszeiten der Demo je Ressourcenart (Tische abends, Werkstatt früh). */
const DEMO_HOURS: Record<string, { start_time: string; end_time: string }> = {
  staff: { start_time: "09:00", end_time: "19:00" },
  table: { start_time: "11:00", end_time: "23:00" },
  room: { start_time: "10:00", end_time: "22:00" },
  bay: { start_time: "07:30", end_time: "17:30" },
  vehicle: { start_time: "08:00", end_time: "18:00" },
  boat: { start_time: "09:00", end_time: "19:00" },
  unit: { start_time: "00:00", end_time: "23:59" },
};

export const BRANCH_DEMO_IDS: string[] = BRANCH_DEMOS.map((d) => d.id);

function must<R extends { data: unknown; error: { message: string } | null }>(res: R, what: string): NonNullable<R["data"]> {
  if (res.error) throw new Error(`Seed fehlgeschlagen (${what}): ${res.error.message}`);
  return res.data as NonNullable<R["data"]>;
}

/** Legt die Branchen-Demos neu an (vorher löschen erledigt applyDemoSeed). */
export async function seedBranchDemos(db: ServiceDb, opts: { now: Date; ownerId: string | null; billingAccountId: string }) {
  const { now, ownerId, billingAccountId } = opts;
  for (const demo of BRANCH_DEMOS) {
    const pkg = parseBranchPackage(must(await db.from("branch_packages").select("*").eq("code", demo.branch).single(), `package ${demo.branch}`));
    if (!pkg) throw new Error(`Seed fehlgeschlagen: Paket ${demo.branch} ungültig`);
    const businessId = demo.id;

    must(
      await db.from("businesses").insert({
        is_demo: true,
        id: businessId,
        name: demo.name,
        slug: demo.slug,
        assistant_name: demo.assistantName,
        address_form: "du",
        branch_code: pkg.code,
        onboarding_completed_at: now.toISOString(),
      }),
      `business ${demo.branch}`,
    );
    if (ownerId) {
      must(
        await db.from("staff_memberships").insert({ business_id: businessId, user_id: ownerId, role: "owner", display_name: "Sam Berger" }),
        `membership ${demo.branch}`,
      );
    }
    must(
      await db.from("business_subscriptions").insert({ business_id: businessId, billing_account_id: billingAccountId, plan_code: "start", status: "active" }),
      `subscription ${demo.branch}`,
    );
    // Wissen: Beispielantworten aus dem Fragebogen des Pakets
    must(
      await db
        .from("knowledge_items")
        .insert(questionnaireFor(pkg).map((q, i) => ({ business_id: businessId, key: q.key, title: q.title, content: q.example, sort: i }))),
      `knowledge ${demo.branch}`,
    );
    if (pkg.services.length) {
      must(
        await db
          .from("services")
          .insert(pkg.services.map((s, i) => ({ business_id: businessId, code: s.code, name: s.name, duration_minutes: s.duration_minutes, max_party: s.capacity ?? 1, sort: i }))),
        `services ${demo.branch}`,
      );
    }
    if (pkg.booking_model !== "lead" && pkg.resources.length) {
      const colors = ["emerald", "sky", "violet", "amber", "rose"];
      const resources = must(
        await db
          .from("resources")
          .insert(
            pkg.resources.map((r, i) => ({
              business_id: businessId,
              name: ("resourceNames" in demo ? demo.resourceNames[i] : undefined) ?? r.name,
              color: colors[i % colors.length],
              kind: r.kind,
              capacity: r.capacity,
              shared: r.shared,
              sort: i,
            })),
          )
          .select("id"),
        `resources ${demo.branch}`,
      );
      must(
        await db.from("availability").insert(
          resources.flatMap((r) =>
            [1, 2, 3, 4, 5, 6].map((weekday) => ({ business_id: businessId, resource_id: r.id, weekday, ...DEMO_HOURS[pkg.resources[0]?.kind ?? "staff"] })),
          ),
        ),
        `availability ${demo.branch}`,
      );
    }
    must(
      await db.from("message_templates").insert({
        business_id: businessId,
        name: "zurueckholen",
        category: "marketing",
        status: "approved",
        body: fillTemplate(pkg.templates.winback, { business: demo.name }),
      }),
      `template ${demo.branch}`,
    );

    // Ein beantwortetes Beispielgespräch, damit „Gespräche“ nicht leer ist
    const contact = must(
      await db
        .from("contacts")
        .insert({ business_id: businessId, display_name: demo.contact.name, phone: demo.contact.phone, source: "whatsapp" })
        .select("id")
        .single(),
      `contact ${demo.branch}`,
    );
    const started = now.getTime() - 50 * 60_000;
    const conv = must(
      await db
        .from("conversations")
        .insert({
          business_id: businessId,
          contact_id: contact.id,
          channel: "whatsapp",
          status: "ai_active",
          last_message_at: new Date(started + 60_000).toISOString(),
          created_at: new Date(started).toISOString(),
        })
        .select("id")
        .single(),
      `conversation ${demo.branch}`,
    );
    const topic = questionnaireFor(pkg).find((q) => q.key === demo.contact.topic) ?? questionnaireFor(pkg)[0];
    const hello = disclosure({ businessName: demo.name, assistantName: demo.assistantName, addressForm: "du" });
    must(
      await db.from("messages").insert([
        { business_id: businessId, conversation_id: conv.id, role: "customer", body: demo.contact.question, created_at: new Date(started).toISOString() },
        { business_id: businessId, conversation_id: conv.id, role: "assistant", body: `${hello} ${topic.example}`, created_at: new Date(started + 60_000).toISOString() },
      ]),
      `messages ${demo.branch}`,
    );

    // Aufenthalte/Mieten: drei fiktive Buchungen, damit der Belegungsplan nicht leer ist
    if (pkg.booking_model === "stay") {
      const { data: units } = await db.from("resources").select("id, kind").eq("business_id", businessId).order("sort");
      const { data: svc } = await db.from("services").select("id").eq("business_id", businessId).order("sort").limit(1);
      const guests = [
        { name: "Familie Okafor", phone: "+4930231251311", unit: 3, from: 1, to: 4, party: 4 },
        { name: "Lukas Brenner", phone: "+4930231251312", unit: 1, from: 2, to: 3, party: 2 },
        { name: "Ines Halvorsen", phone: "+4930231251313", unit: 0, from: 6, to: 9, party: 1 },
      ];
      for (const g of guests) {
        const unit = units?.[g.unit] ?? units?.[0];
        if (!unit || !svc?.[0]) break;
        const guest = must(
          await db.from("contacts").insert({ business_id: businessId, display_name: g.name, phone: g.phone, source: "whatsapp" }).select("id").single(),
          `stay contact ${demo.branch}`,
        );
        const day = (n: number) => berlinYmd(new Date(now.getTime() + n * 86_400_000));
        const booked = must(
          await db.rpc("book_stay", {
            p_business_id: businessId,
            p_contact_id: guest.id,
            p_conversation_id: null as unknown as string,
            p_resource_id: unit.id,
            p_service_id: svc[0].id,
            p_from: day(g.from),
            p_to: day(g.to),
            p_party_size: g.party,
            p_idempotency_key: `demo:${demo.branch}:${g.phone}`,
            p_created_by: "assistant",
          }),
          `stay ${demo.branch}`,
        );
        if (booked[0]?.status !== "booked") throw new Error(`Seed fehlgeschlagen (stay ${demo.branch}): ${booked[0]?.status}`);
      }
    }

    // Betriebe ohne Kalender: zwei fiktive Anfragen (neu / in Arbeit), damit „Anfragen“ nicht leer ist
    if (pkg.booking_model === "lead") {
      const samples = [
        { name: "Karla Wendt", phone: "+4930231251402", topic: "Die Heizung im Bad wird nicht mehr richtig warm.", location: "12345 Musterstadt", minutesAgo: 35, status: "new" },
        { name: "Emre Aydin", phone: "+4930231251403", topic: "Angebot für ein neues Waschbecken samt Einbau.", location: "12347 Musterdorf", minutesAgo: 26 * 60, status: "in_progress" },
      ] as const;
      const allowed = new Set(pkg.lead_fields.map((f) => f.key));
      for (const s of samples) {
        const at = new Date(now.getTime() - s.minutesAgo * 60_000).toISOString();
        const c = must(
          await db.from("contacts").insert({ business_id: businessId, display_name: s.name, phone: s.phone, source: "whatsapp", created_at: at }).select("id").single(),
          `lead contact ${demo.branch}`,
        );
        const cv = must(
          await db
            .from("conversations")
            .insert({ business_id: businessId, contact_id: c.id, channel: "whatsapp", status: "ai_active", last_message_at: at, created_at: at })
            .select("id")
            .single(),
          `lead conversation ${demo.branch}`,
        );
        must(
          await db.from("messages").insert([
            { business_id: businessId, conversation_id: cv.id, role: "customer", body: s.topic, created_at: at },
            {
              business_id: businessId,
              conversation_id: cv.id,
              role: "assistant",
              body: `${hello} Danke! Ich habe deine ${pkg.vocabulary.booking} an unser Team weitergegeben. Wir melden uns so schnell wie möglich bei dir.`,
              created_at: new Date(new Date(at).getTime() + 30_000).toISOString(),
            },
          ]),
          `lead messages ${demo.branch}`,
        );
        const fields = Object.fromEntries(
          Object.entries({ name: s.name, contact: s.phone, topic: s.topic, location: s.location }).filter(([k]) => allowed.has(k)),
        );
        must(
          await db.from("inquiries").insert({
            business_id: businessId,
            contact_id: c.id,
            conversation_id: cv.id,
            fields,
            status: s.status,
            idempotency_key: `demo:${demo.branch}:${s.phone}`,
            created_at: at,
          }),
          `inquiry ${demo.branch}`,
        );
      }
    }
  }
}
