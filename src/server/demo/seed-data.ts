import { DEFAULT_ASSISTANT_NAME, disclosure } from "@/domain/voice";
import { addDaysYmd, berlinToUtc, berlinYmd, isoWeekday, type Ymd } from "@/lib/time";

/**
 * Fiktive Demo-Daten. Alle Namen, Adressen und Nummern sind erfunden.
 * Telefonnummern stammen aus dem von der Bundesnetzagentur für Medienproduktionen
 * vorgesehenen Bereich +49 30 23125 xxx.
 */

export const DEMO_BUSINESS_ID = "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a01";
/** Zweites Studio derselben (fiktiven) Kette – zeigt Mandantentrennung und Studio-Wechsel. */
export const DEMO_BUSINESS_2_ID = "6b1d6c2e-1f0a-4c55-9a51-0c9a3e7e1a02";

export const DEMO_OWNER_EMAIL = "inhaber@studio-nord.test";

export const DEMO_BUSINESS = {
  id: DEMO_BUSINESS_ID,
  name: "Demo-Studio Nord",
  slug: "demo-studio-nord",
  assistantName: DEFAULT_ASSISTANT_NAME,
  addressForm: "du" as const,
};

export const DEMO_BUSINESS_2 = {
  id: DEMO_BUSINESS_2_ID,
  name: "Demo-Studio Süd",
  slug: "demo-studio-sued",
  assistantName: "Nova",
  addressForm: "sie" as const,
};

const HELLO_NORD = disclosure({
  businessName: DEMO_BUSINESS.name,
  assistantName: DEMO_BUSINESS.assistantName,
  addressForm: DEMO_BUSINESS.addressForm,
});

export type DemoStaff = { email: string; displayName: string; role: "owner" | "admin" | "staff"; businesses: string[] };

export const DEMO_STAFF: DemoStaff[] = [
  { email: DEMO_OWNER_EMAIL, displayName: "Sam Berger", role: "owner", businesses: [DEMO_BUSINESS_ID, DEMO_BUSINESS_2_ID] },
  { email: "team@studio-nord.test", displayName: "Tobias Lang", role: "staff", businesses: [DEMO_BUSINESS_ID] },
  { email: "team@studio-sued.test", displayName: "Ida Roth", role: "staff", businesses: [DEMO_BUSINESS_2_ID] },
];

export const TRAINERS = [
  { key: "anna", name: "Anna Weber", color: "emerald" },
  { key: "markus", name: "Markus Klein", color: "sky" },
  { key: "sarah", name: "Sarah Hoffmann", color: "violet" },
] as const;
export type ResourceKey = (typeof TRAINERS)[number]["key"];

export const SERVICES = [
  { code: "probetraining", name: "Probetraining", duration: 30 },
  { code: "trainingsberatung", name: "Trainingsberatung", duration: 30 },
  { code: "personal_training", name: "Personal Training", duration: 60 },
] as const;
export type ServiceCode = (typeof SERVICES)[number]["code"];

/** Arbeitszeiten (Berliner Wanduhrzeit), ISO-Wochentag 1 = Montag */
export const AVAILABILITY: { resource: ResourceKey; weekdays: number[]; start: string; end: string }[] = [
  { resource: "anna", weekdays: [1, 2, 3, 4, 5], start: "08:00", end: "14:00" },
  { resource: "anna", weekdays: [6], start: "09:00", end: "13:00" },
  { resource: "markus", weekdays: [1, 2, 3, 4, 5], start: "14:00", end: "21:00" },
  { resource: "sarah", weekdays: [2, 4], start: "10:00", end: "19:00" },
  { resource: "sarah", weekdays: [1, 3, 5], start: "16:00", end: "20:00" },
  { resource: "sarah", weekdays: [6], start: "10:00", end: "16:00" },
];

export const KNOWLEDGE: { key: string; title: string; content: string }[] = [
  {
    key: "opening_hours",
    title: "Öffnungszeiten",
    content:
      "Montag bis Freitag 6:00–23:00 Uhr, Samstag und Sonntag 8:00–20:00 Uhr. An Feiertagen 9:00–18:00 Uhr.\nBetreute Zeiten mit Trainer·innen vor Ort: Montag bis Freitag 8:00–21:00 Uhr, Samstag 9:00–16:00 Uhr.",
  },
  {
    key: "address",
    title: "Adresse & Anfahrt",
    content:
      "Demo-Studio Nord, Beispielallee 12, 10999 Berlin (fiktive Adresse).\nFahrradstellplätze im Hof, nächste Haltestelle „Beispielplatz“ (2 Minuten zu Fuß).",
  },
  {
    key: "services",
    title: "Leistungen",
    content:
      "Probetraining (30 Minuten, kostenlos): Studio kennenlernen und Einweisung an den Geräten.\nTrainingsberatung (30 Minuten): Ziele besprechen und Trainingsplan erstellen.\nPersonal Training (60 Minuten): Einzeltraining mit einer Trainerin oder einem Trainer.",
  },
  {
    key: "pricing",
    title: "Tarife",
    content:
      "Flex: 39,90 € pro Monat, monatlich kündbar.\nBasic (12 Monate Laufzeit): 29,90 € pro Monat.\nPremium (12 Monate Laufzeit, inkl. Kurse und Getränke): 44,90 € pro Monat.\nEinmalige Startgebühr: 19,00 €.\nPersonal Training: 69,00 € pro Einheit (60 Minuten).\nDas Probetraining ist kostenlos.",
  },
  {
    key: "booking_rules",
    title: "Buchungsregeln",
    content:
      "Termine können frühestens 2 Stunden im Voraus gebucht werden.\nEin kostenloses Probetraining pro Person.\nTerminänderungen bitte direkt mit dem Team abstimmen.",
  },
  {
    key: "what_to_bring",
    title: "Was mitbringen?",
    content:
      "Saubere Hallenschuhe, bequeme Sportkleidung, ein Handtuch und etwas zu trinken. Ein Schloss für den Spind kann am Empfang ausgeliehen werden.",
  },
  {
    key: "handoff_rules",
    title: "Übergabe an das Team",
    content:
      "An das Team übergeben bei: Kündigung oder Vertragsänderung, Zahlungsfragen, Beschwerden, gesundheitlichen Fragen und wenn die Person ausdrücklich mit einem Menschen sprechen möchte.",
  },
];

export type SeedContact = {
  key: string;
  name: string;
  phone: string;
  source: "website" | "instagram_form" | "import" | "whatsapp_link";
  lifecycle: "lead" | "member";
  notes: string;
  conversation?: {
    status: "ai_active" | "awaiting_reply" | "team_required" | "team_active" | "closed";
    assignedTo?: "team@studio-nord.test";
    handoffReason?: string;
    /** Minuten vor „jetzt“ */
    startedMinutesAgo: number;
    messages: { role: "customer" | "assistant" | "staff" | "system"; body: string; staff?: "team@studio-nord.test" }[];
  };
  membership?: { status: "sent" | "completed" | "unknown"; plan: string; sentDaysAgo: number };
  permissions?: { kind: "followup" | "marketing"; status: "granted" | "revoked"; source: "chat_consent" | "chat_opt_out" | "staff" }[];
  followup?: { dueInHours: number };
};

export const CONTACTS: SeedContact[] = [
  {
    key: "lea",
    name: "Lea Schneider",
    phone: "+493023125001",
    source: "website",
    lifecycle: "lead",
    notes: "",
    conversation: {
      status: "ai_active",
      startedMinutesAgo: 95,
      messages: [
        { role: "customer", body: "Hi, wie lange habt ihr am Wochenende geöffnet?" },
        {
          role: "assistant",
          body: `${HELLO_NORD} Am Samstag und Sonntag haben wir von 8:00 bis 20:00 Uhr geöffnet. Kann ich dir sonst noch helfen?`,
        },
      ],
    },
  },
  {
    key: "jonas",
    name: "Jonas Becker",
    phone: "+493023125002",
    source: "instagram_form",
    lifecycle: "lead",
    notes: "Interesse an Firmenfitness.",
    conversation: {
      status: "team_required",
      handoffReason: "Frage zu Firmenkonditionen",
      startedMinutesAgo: 40,
      messages: [
        { role: "customer", body: "Gibt es bei euch Rabatte für Firmen? Wir wären etwa 15 Leute." },
        {
          role: "assistant",
          body: `${HELLO_NORD} Zu Firmenkonditionen habe ich leider keine verlässlichen Informationen. Ich gebe dein Anliegen an unser Team weiter – jemand meldet sich hier im Chat bei dir.`,
        },
        { role: "system", body: "An das Team übergeben: Frage zu Firmenkonditionen" },
      ],
    },
  },
  {
    key: "miriam",
    name: "Miriam Yilmaz",
    phone: "+493023125003",
    source: "whatsapp_link",
    lifecycle: "lead",
    notes: "",
    conversation: {
      status: "ai_active",
      startedMinutesAgo: 60 * 20,
      messages: [
        { role: "customer", body: "Was kostet bei euch eine Mitgliedschaft?" },
        {
          role: "assistant",
          body: `${HELLO_NORD} Unsere Tarife: Flex 39,90 € pro Monat (monatlich kündbar), Basic 29,90 € pro Monat (12 Monate), Premium 44,90 € pro Monat (12 Monate, inkl. Kurse und Getränke). Einmalige Startgebühr: 19,00 €. Soll ich dir den Link zur Online-Anmeldung schicken?`,
        },
        { role: "customer", body: "Ja gerne" },
        { role: "assistant", body: "Hier ist dein persönlicher Link zur Anmeldung. Der Vertrag wird direkt beim Anbieter abgeschlossen." },
        { role: "assistant", body: "Darf ich dich in 24 Stunden einmal kurz daran erinnern? Antworte einfach mit „Ja“ oder „Nein“." },
        { role: "customer", body: "Ja" },
        { role: "system", body: "Einwilligung in eine einmalige Erinnerung gespeichert." },
      ],
    },
    membership: { status: "sent", plan: "flex", sentDaysAgo: 0 },
    permissions: [{ kind: "followup", status: "granted", source: "chat_consent" }],
    followup: { dueInHours: 4 },
  },
  {
    key: "david",
    name: "David Wagner",
    phone: "+493023125004",
    source: "import",
    lifecycle: "member",
    notes: "Mitglied seit 2024 (fiktiv).",
    conversation: {
      status: "closed",
      startedMinutesAgo: 60 * 24 * 3,
      messages: [
        { role: "customer", body: "Kann ich nächste Woche ein Personal Training bei Markus buchen?" },
        { role: "staff", body: "Hi David, klar – ich habe dir einen Termin eingetragen. Viele Grüße, Tobias", staff: "team@studio-nord.test" },
        { role: "system", body: "Gespräch abgeschlossen" },
      ],
    },
  },
  {
    key: "sophie",
    name: "Sophie Krüger",
    phone: "+493023125005",
    source: "website",
    lifecycle: "lead",
    notes: "",
    conversation: {
      status: "closed",
      startedMinutesAgo: 60 * 26,
      messages: [
        { role: "customer", body: "Ich würde gern ein Probetraining machen." },
        {
          role: "assistant",
          body: `${HELLO_NORD} Dein Probetraining ist gebucht. Bis bald!`,
        },
      ],
    },
  },
  {
    key: "paul",
    name: "Paul Neumann",
    phone: "+493023125006",
    source: "instagram_form",
    lifecycle: "lead",
    notes: "",
    conversation: {
      status: "team_active",
      assignedTo: "team@studio-nord.test",
      handoffReason: "Wunsch nach persönlichem Gespräch",
      startedMinutesAgo: 25,
      messages: [
        { role: "customer", body: "Kann ich bitte mit jemandem aus dem Team sprechen?" },
        {
          role: "assistant",
          body: `${HELLO_NORD} Gern, ich gebe dich an unser Team weiter.`,
        },
        { role: "system", body: "An das Team übergeben: Wunsch nach persönlichem Gespräch" },
        { role: "system", body: "Vom Team übernommen (Tobias Lang)" },
        { role: "staff", body: "Hallo Paul, hier ist Tobias. Wie kann ich dir helfen?", staff: "team@studio-nord.test" },
      ],
    },
  },
  {
    key: "emma",
    name: "Emma Hartmann",
    phone: "+493023125007",
    source: "import",
    lifecycle: "member",
    notes: "",
    conversation: {
      status: "closed",
      startedMinutesAgo: 60 * 24 * 6,
      messages: [
        { role: "customer", body: "Bitte keine weiteren Nachrichten." },
        {
          role: "assistant",
          body: "Alles klar – wir senden dir keine weiteren Nachrichten von uns aus. Wenn du uns schreibst, antworten wir natürlich gern.",
        },
        { role: "system", body: "Abmeldung gespeichert: keine Erinnerungen oder werblichen Nachrichten." },
      ],
    },
    permissions: [
      { kind: "followup", status: "revoked", source: "chat_opt_out" },
      { kind: "marketing", status: "revoked", source: "chat_opt_out" },
    ],
  },
  {
    key: "hannah",
    name: "Hannah Fischer",
    phone: "+493023125009",
    source: "instagram_form",
    lifecycle: "member",
    notes: "",
    conversation: {
      status: "closed",
      startedMinutesAgo: 60 * 24 * 5,
      messages: [
        { role: "customer", body: "Hallo! Kann ich mich auch online anmelden?" },
        { role: "assistant", body: `${HELLO_NORD} Ja, gern – hier ist dein persönlicher Link zur Online-Anmeldung.` },
        { role: "customer", body: "Hat geklappt, danke!" },
        { role: "assistant", body: "Super, willkommen bei uns! Wir freuen uns auf dich." },
        { role: "system", body: "Anmeldung abgeschlossen (Bestätigung des Anmeldeanbieters)." },
        { role: "system", body: "Gespräch abgeschlossen" },
      ],
    },
    membership: { status: "completed", plan: "flex", sentDaysAgo: 5 },
  },
  {
    key: "felix",
    name: "Felix Wolf",
    phone: "+493023125008",
    source: "whatsapp_link",
    lifecycle: "lead",
    notes: "",
    membership: { status: "unknown", plan: "basic", sentDaysAgo: 2 },
    conversation: {
      status: "ai_active",
      startedMinutesAgo: 60 * 24 * 2,
      messages: [
        { role: "customer", body: "Schickt ihr mir den Anmeldelink?" },
        { role: "assistant", body: `${HELLO_NORD} Hier ist dein persönlicher Link zur Anmeldung.` },
        { role: "system", body: "Rückmeldung des Anmeldeanbieters fehlt – Status unklar, bitte prüfen." },
      ],
    },
  },
];

/** Bestehende Termine relativ zu „heute“ (Berliner Kalender). */
export const APPOINTMENTS: { contact: string; resource: ResourceKey; service: ServiceCode; dayOffset: number; time: string }[] = [
  { contact: "sophie", resource: "anna", service: "probetraining", dayOffset: 1, time: "10:00" },
  { contact: "david", resource: "markus", service: "personal_training", dayOffset: 2, time: "17:00" },
  { contact: "emma", resource: "sarah", service: "trainingsberatung", dayOffset: 3, time: "16:30" },
  { contact: "lea", resource: "markus", service: "trainingsberatung", dayOffset: 4, time: "15:00" },
];

/** Verschiebt einen Tag so lange, bis der Trainer an diesem Wochentag zur Uhrzeit arbeitet. */
export function resolveBookingDay(today: Ymd, resource: ResourceKey, dayOffset: number, time: string, service: ServiceCode): Ymd {
  const duration = SERVICES.find((s) => s.code === service)!.duration;
  for (let extra = 0; extra < 14; extra++) {
    const ymd = addDaysYmd(today, dayOffset + extra);
    const wd = isoWeekday(ymd);
    const fits = AVAILABILITY.some((a) => {
      if (a.resource !== resource || !a.weekdays.includes(wd)) return false;
      const start = berlinToUtc(ymd, a.start).getTime();
      const end = berlinToUtc(ymd, a.end).getTime();
      const s = berlinToUtc(ymd, time).getTime();
      return s >= start && s + duration * 60_000 <= end;
    });
    if (fits) return ymd;
  }
  throw new Error("Kein passender Tag für Seed-Termin gefunden");
}

export function seedToday(now: Date): Ymd {
  return berlinYmd(now);
}

/** Kleiner Datensatz für das zweite Studio (Sie-Form, eigene Assistenz „Nova“). */
export const BUSINESS_2_TRAINERS = [{ name: "Lena Fuchs", color: "amber" }] as const;
export const BUSINESS_2_KNOWLEDGE: { key: string; title: string; content: string }[] = [
  { key: "opening_hours", title: "Öffnungszeiten", content: "Montag bis Samstag 7:00–22:00 Uhr, Sonntag 9:00–18:00 Uhr." },
  { key: "address", title: "Adresse & Anfahrt", content: "Demo-Studio Süd, Musterweg 5, 80331 München (fiktive Adresse)." },
  { key: "services", title: "Leistungen", content: "Probetraining (30 Minuten, kostenlos) und Trainingsberatung (30 Minuten)." },
  { key: "pricing", title: "Tarife", content: "Monatlich kündbar: 34,90 € pro Monat. 12 Monate: 27,90 € pro Monat." },
  { key: "booking_rules", title: "Buchungsregeln", content: "Termine frühestens 2 Stunden im Voraus." },
  { key: "what_to_bring", title: "Was mitbringen?", content: "Sportkleidung, Hallenschuhe, Handtuch." },
  { key: "handoff_rules", title: "Übergabe an das Team", content: "Bei Vertrag, Zahlung, Beschwerden, Gesundheit oder Wunsch nach einem Menschen." },
];
export const BUSINESS_2_CONTACT = {
  name: "Mara Vogt",
  phone: "+493023125101",
  question: "Haben Sie am Sonntag geöffnet?",
  answer: `${disclosure({ businessName: DEMO_BUSINESS_2.name, assistantName: DEMO_BUSINESS_2.assistantName, addressForm: "sie" })} Ja, sonntags haben wir von 9:00 bis 18:00 Uhr geöffnet.`,
};

/** Fiktive, länger inaktive Mitglieder (Import) für die Reaktivierungs-Demo. */
export const INACTIVE_MEMBERS: { name: string; daysAgo: number; consent: boolean }[] = [
  { name: "Nora Albrecht", daysAgo: 95, consent: true },
  { name: "Timo Brandt", daysAgo: 130, consent: true },
  { name: "Lina Keller", daysAgo: 75, consent: true },
  { name: "Omar Haddad", daysAgo: 200, consent: false },
  { name: "Greta Lorenz", daysAgo: 20, consent: true },
];
