import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hasAdReferral } from "@/server/chatwoot/payload";
import { ConnectorError } from "@/server/connectors/http";
import { getLead, getWabaName, listMessageTemplates, mapTemplateStatus } from "@/server/meta/graph";
import { leadConsent, normalizeLeadPhone, parseLeadgenWebhook, verifyMetaSignature } from "@/server/meta/leads";
import { fakeFetch, fixture } from "../support/fixtures";

const TOKEN = "EAAtesttoken";
const noSleep = async () => undefined;
const kind = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ConnectorError ? e.kind : String(e)));

describe("Meta Graph API – Vorlagen", () => {
  it("folgt der Seitennavigation, sendet das Token nur als Kopfzeile", async () => {
    const f = fakeFetch({
      "GET /v24.0/102290129340398/message_templates?fields=name,language,status,category&limit=100&after=": { json: fixture("meta", "templates-page2") },
      "GET /v24.0/102290129340398/message_templates": { json: fixture("meta", "templates-page1") },
    });
    const list = await listMessageTemplates({ token: TOKEN, fetch: f.fetch }, "102290129340398");
    expect(list.map((t) => `${t.name}:${t.language}:${t.status}`)).toEqual(["termin_erinnerung:de:APPROVED", "rueckhol_aktion:de:REJECTED", "warteliste_frei:de_DE:PENDING", "bewertung_bitte:de:PAUSED"]);
    expect(f.calls).toHaveLength(2);
    for (const c of f.calls) {
      expect(c.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(c.url).not.toContain(TOKEN);
      expect(c.url).not.toContain("access_token");
    }
  });

  it("Status aus Meta: nur APPROVED gilt als freigegeben", () => {
    expect(mapTemplateStatus("APPROVED")).toBe("approved");
    for (const s of ["REJECTED", "PAUSED", "DISABLED", "LIMIT_EXCEEDED"]) expect(mapTemplateStatus(s)).toBe("rejected");
    for (const s of ["PENDING", "IN_APPEAL", "etwas_neues"]) expect(mapTemplateStatus(s)).toBe("submitted");
  });

  it("abgelaufenes Token → Zugangsfehler ohne Wiederholung; Rate-Limit → Wiederholung, dann Erfolg", async () => {
    const expired = fakeFetch({ "GET /v24.0/102290129340398": { status: 400, json: fixture("meta", "error-token") } });
    expect(await kind(getWabaName({ token: TOKEN, fetch: expired.fetch, sleep: noSleep }, "102290129340398"))).toBe("auth");
    expect(expired.calls).toHaveLength(1);

    const limited = fakeFetch({ "GET /v24.0/102290129340398/message_templates": [{ status: 400, json: fixture("meta", "error-rate-limit") }, { json: fixture("meta", "templates-page2") }] });
    const list = await listMessageTemplates({ token: TOKEN, fetch: limited.fetch, sleep: noSleep }, "102290129340398");
    expect(list).toHaveLength(2);
    expect(limited.calls).toHaveLength(2);

    const down = fakeFetch({ "GET /v24.0/102290129340398/message_templates": { status: 400, json: fixture("meta", "error-rate-limit") } });
    expect(await kind(listMessageTemplates({ token: TOKEN, fetch: down.fetch, sleep: noSleep }, "102290129340398"))).toBe("rate_limit");
  });

  it("Serverfehler und Netzfehler werden wiederholt; ungültige Kennungen gehen gar nicht erst raus", async () => {
    const flaky = fakeFetch({ "GET /v24.0/102290129340398": [{ status: 500, json: {} }, new Error("ECONNRESET"), { json: { name: "Studio Nord", id: "102290129340398" } }] });
    expect(await getWabaName({ token: TOKEN, fetch: flaky.fetch, sleep: noSleep }, "102290129340398")).toBe("Studio Nord");
    const none = fakeFetch({});
    await expect(listMessageTemplates({ token: TOKEN, fetch: none.fetch }, "../me")).rejects.toThrow();
    await expect(getLead({ token: TOKEN, fetch: none.fetch }, "abc")).rejects.toThrow();
    expect(none.calls).toHaveLength(0);
  });

  it("andere Graph-Version über die Einstellung", async () => {
    const f = fakeFetch({ "GET /v25.0/102290129340398": { json: { name: "X" } } });
    await getWabaName({ token: TOKEN, version: "v25.0", fetch: f.fetch }, "102290129340398");
    expect(f.calls[0].url).toBe("https://graph.facebook.com/v25.0/102290129340398?fields=name");
  });
});

describe("Lead-Anzeigen", () => {
  it("Lead abholen: Felder wie im Formular", async () => {
    const f = fakeFetch({ "GET /v24.0/444444444444": { json: fixture("meta", "lead") } });
    const lead = await getLead({ token: TOKEN, fetch: f.fetch }, "444444444444");
    expect(lead).toEqual({ id: "444444444444", fields: { full_name: "Lena Beispiel", phone_number: "0170 5550123", einwilligung_whatsapp: "Ja" } });
  });

  it("Webhook lesen: nur Seite + leadgen + Ziffern-Kennungen", () => {
    expect(parseLeadgenWebhook(fixture("meta", "webhook-leadgen"))).toEqual([{ leadgenId: "444444444444", pageId: "777000111222" }]);
    expect(parseLeadgenWebhook({ object: "instagram", entry: [] })).toEqual([]);
    expect(parseLeadgenWebhook({ object: "page", entry: [{ changes: [{ field: "feed", value: { leadgen_id: "1234567", page_id: "1234567" } }] }] })).toEqual([]);
    expect(parseLeadgenWebhook({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "1; drop", page_id: "1234567" } }] }] })).toEqual([]);
    expect(parseLeadgenWebhook(null)).toEqual([]);
  });

  it("Signatur: HMAC-SHA256 über den Rohtext; alles andere wird abgelehnt", () => {
    const secret = "0123456789abcdef0123456789abcdef";
    const raw = JSON.stringify(fixture("meta", "webhook-leadgen"));
    const good = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    expect(verifyMetaSignature(raw, good, secret)).toBe(true);
    expect(verifyMetaSignature(`${raw} `, good, secret)).toBe(false);
    expect(verifyMetaSignature(raw, good, "ffffffffffffffffffffffffffffffff")).toBe(false);
    expect(verifyMetaSignature(raw, good.replace("sha256=", "sha1="), secret)).toBe(false);
    expect(verifyMetaSignature(raw, "sha256=zz", secret)).toBe(false);
    expect(verifyMetaSignature(raw, null, secret)).toBe(false);
  });

  it("Einwilligung nur mit eigenem, bejahtem Feld – das Absenden allein genügt nicht", () => {
    expect(leadConsent({ full_name: "Lena", einwilligung_whatsapp: "Ja" })).toEqual({ granted: true, note: "Lead-Formular, Feld „einwilligung_whatsapp“" });
    expect(leadConsent({ marketing_consent: "true" }).granted).toBe(true);
    expect(leadConsent({ einwilligung_whatsapp: "Nein" }).granted).toBe(false);
    expect(leadConsent({ full_name: "Lena", phone_number: "+49170", whatsapp_nummer: "+49170555" }).granted).toBe(false);
    expect(leadConsent({}).granted).toBe(false);
  });

  it("Telefonnummern werden vereinheitlicht; Ungültiges verworfen", () => {
    expect(normalizeLeadPhone("0170 5550123")).toBe("+491705550123");
    expect(normalizeLeadPhone("+49 (151) 555-01234")).toBe("+4915155501234");
    expect(normalizeLeadPhone("0049 170 5550123")).toBe("+491705550123");
    expect(normalizeLeadPhone("123")).toBeNull();
    expect(normalizeLeadPhone("ruf mich an")).toBeNull();
    expect(normalizeLeadPhone(undefined)).toBeNull();
  });
});

describe("Herkunft Click-to-WhatsApp", () => {
  it("erkennt das referral von Meta an den bekannten Stellen", () => {
    expect(hasAdReferral({ content_attributes: { referral: { source_type: "ad", headline: "Probetraining" } } })).toBe(true);
    expect(hasAdReferral({ conversation: { additional_attributes: { referral: { ctwa_clid: "abc" } } } })).toBe(true);
    expect(hasAdReferral({ content_attributes: { referral: { source_type: "post" } } })).toBe(false);
    expect(hasAdReferral({ content: "Hallo" })).toBe(false);
    expect(hasAdReferral(null)).toBe(false);
  });
});
