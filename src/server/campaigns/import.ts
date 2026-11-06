import "server-only";
import { readSheet } from "read-excel-file/node";
import { parseCsv, parseRows, type ImportIssue, type ImportRow } from "@/domain/contact-import";
import type { Db } from "@/server/supabase/clients";

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export type ImportSummary = {
  created: number;
  updated: number;
  consentGranted: number;
  consentKeptRevoked: number;
  issues: ImportIssue[];
};

/** Liest Excel (.xlsx) oder CSV in Zeilen. */
export async function readContactFile(name: string, bytes: Buffer): Promise<{ rows?: ImportRow[]; issues?: ImportIssue[]; error?: string }> {
  if (bytes.length > MAX_IMPORT_BYTES) return { error: "Datei ist größer als 2 MB." };
  let table: unknown[][];
  try {
    if (/\.xlsx$/i.test(name)) table = (await readSheet(bytes)) as unknown[][];
    else if (/\.(csv|txt)$/i.test(name)) table = parseCsv(bytes.toString("utf8"));
    else return { error: "Bitte eine .xlsx- oder .csv-Datei hochladen." };
  } catch {
    return { error: "Die Datei konnte nicht gelesen werden." };
  }
  return parseRows(table);
}

/**
 * Speichert importierte Kontakte (Abgleich über Telefonnummer). Einwilligung „ja“ → Marketing-Erlaubnis
 * mit Nachweis (Quelle import). Eine bestehende Abmeldung wird NIE durch einen Import überschrieben.
 */
export async function persistImport(db: Db, businessId: string, rows: ImportRow[], fileLabel: string, actorUserId: string): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, consentGranted: 0, consentKeptRevoked: 0, issues: [] };
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const phones = chunk.map((r) => r.phone);
    const { data: existing } = await db.from("contacts").select("id, phone").eq("business_id", businessId).in("phone", phones);
    const byPhone = new Map((existing ?? []).map((c) => [c.phone!, c.id]));

    const toCreate = chunk.filter((r) => !byPhone.has(r.phone));
    if (toCreate.length) {
      const { data: created } = await db
        .from("contacts")
        .insert(
          toCreate.map((r) => ({
            business_id: businessId,
            display_name: r.name,
            phone: r.phone,
            source: "import",
            lifecycle: r.lifecycle,
            last_visit_at: r.lastVisitAt?.toISOString() ?? null,
          })),
        )
        .select("id, phone");
      for (const c of created ?? []) byPhone.set(c.phone!, c.id);
      summary.created += created?.length ?? 0;
    }
    for (const r of chunk.filter((x) => !toCreate.includes(x))) {
      if (r.lastVisitAt) {
        await db.from("contacts").update({ last_visit_at: r.lastVisitAt.toISOString() }).eq("business_id", businessId).eq("id", byPhone.get(r.phone)!);
      }
      summary.updated++;
    }

    const consenting = chunk.filter((r) => r.marketingConsent && byPhone.has(r.phone));
    if (consenting.length) {
      const ids = consenting.map((r) => byPhone.get(r.phone)!);
      const { data: perms } = await db
        .from("communication_permissions")
        .select("contact_id, status")
        .eq("business_id", businessId)
        .eq("kind", "marketing")
        .in("contact_id", ids);
      const revoked = new Set((perms ?? []).filter((p) => p.status === "revoked").map((p) => p.contact_id));
      const grant = consenting.filter((r) => !revoked.has(byPhone.get(r.phone)!));
      summary.consentKeptRevoked += consenting.length - grant.length;
      if (grant.length) {
        await db.from("communication_permissions").upsert(
          grant.map((r) => ({
            business_id: businessId,
            contact_id: byPhone.get(r.phone)!,
            kind: "marketing",
            status: "granted",
            source: "import",
            consent_at: r.consentAt?.toISOString() ?? null,
            consent_note: `Import „${fileLabel.slice(0, 80)}“, Zeile ${r.line}`,
            updated_by: actorUserId,
          })),
          { onConflict: "business_id,contact_id,kind" },
        );
        summary.consentGranted += grant.length;
      }
    }
  }
  await db.from("audit_events").insert({
    business_id: businessId,
    actor_type: "staff",
    actor_user_id: actorUserId,
    action: "contacts.imported",
    details: { created: summary.created, updated: summary.updated, consent: summary.consentGranted, kept_revoked: summary.consentKeptRevoked },
  });
  return summary;
}

/** Empfänger einer Reaktivierung: Einwilligung erteilt, nicht abgemeldet, letzter Besuch älter als X Tage. */
export async function queueReactivationRecipients(db: Db, businessId: string, campaignId: string, inactiveDays: number, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - inactiveDays * 86_400_000).toISOString();
  const { data: perms } = await db
    .from("communication_permissions")
    .select("contact_id")
    .eq("business_id", businessId)
    .eq("kind", "marketing")
    .eq("status", "granted")
    .limit(10_000);
  const ids = (perms ?? []).map((p) => p.contact_id);
  if (!ids.length) return 0;
  let queued = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const { data: contacts } = await db
      .from("contacts")
      .select("id")
      .eq("business_id", businessId)
      .in("id", ids.slice(i, i + 500))
      .is("anonymized_at", null)
      .not("phone", "is", null)
      .lt("last_visit_at", cutoff);
    if (contacts?.length) {
      const { data } = await db
        .from("campaign_recipients")
        .upsert(
          contacts.map((c) => ({ business_id: businessId, campaign_id: campaignId, contact_id: c.id })),
          { onConflict: "campaign_id,contact_id", ignoreDuplicates: true },
        )
        .select("id");
      queued += data?.length ?? 0;
    }
  }
  return queued;
}

export type AudienceKind = "reactivation" | "import";

/**
 * Vorschau „Kunden zurückholen“: wer würde eine Nachricht bekommen?
 * Dieselben Regeln wie beim Versand – Einwilligung, keine Abmeldung, Telefonnummer, nicht anonymisiert,
 * in diesem Quartal noch nicht angeschrieben. Gezählt wird nur; angelegt wird nichts.
 */
export async function countAudience(
  db: Db,
  businessId: string,
  opts: { kind: AudienceKind; inactiveDays?: number; quarter: string },
  now: Date,
): Promise<{ eligible: number; blockedThisQuarter: number; withoutConsent: number }> {
  let perms = db
    .from("communication_permissions")
    .select("contact_id")
    .eq("business_id", businessId)
    .eq("kind", "marketing")
    .eq("status", "granted")
    .limit(10_000);
  if (opts.kind === "import") perms = perms.eq("source", "import");
  const { data: granted } = await perms;
  const consenting = new Set((granted ?? []).map((p) => p.contact_id));

  let contacts = db.from("contacts").select("id").eq("business_id", businessId).is("anonymized_at", null).not("phone", "is", null).limit(10_000);
  if (opts.kind === "reactivation") {
    const cutoff = new Date(now.getTime() - (opts.inactiveDays ?? 60) * 86_400_000).toISOString();
    contacts = contacts.lt("last_visit_at", cutoff);
  }
  const [{ data: candidates }, { data: sends }] = await Promise.all([
    contacts,
    db.from("marketing_sends").select("contact_id").eq("business_id", businessId).eq("quarter", opts.quarter).limit(10_000),
  ]);
  const contacted = new Set((sends ?? []).map((s) => s.contact_id));
  let eligible = 0;
  let blockedThisQuarter = 0;
  let withoutConsent = 0;
  for (const c of candidates ?? []) {
    // Import: nur Personen mit Einwilligung aus dem Import kommen überhaupt in Frage
    if (!consenting.has(c.id)) {
      if (opts.kind === "reactivation") withoutConsent++;
      continue;
    }
    if (contacted.has(c.id)) blockedThisQuarter++;
    else eligible++;
  }
  return { eligible, blockedThisQuarter, withoutConsent };
}
