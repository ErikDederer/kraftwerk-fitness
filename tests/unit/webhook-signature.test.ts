import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isFresh, verifyMetaSignature } from "@/server/webhooks/signature";

const secret = "test-app-secret";
const body = JSON.stringify({ entry: [{ id: "1" }] });
const sign = (b: string, s = secret) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;

describe("verifyMetaSignature", () => {
  it("akzeptiert eine gültige Signatur", () => expect(verifyMetaSignature(body, sign(body), secret)).toBe(true));
  it("lehnt manipulierten Body ab", () => expect(verifyMetaSignature(body + " ", sign(body), secret)).toBe(false));
  it("lehnt falsches Secret ab", () => expect(verifyMetaSignature(body, sign(body, "anders"), secret)).toBe(false));
  it("lehnt fehlende oder kaputte Header ab", () => {
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=abc", secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", secret)).toBe(false);
  });
});

describe("isFresh", () => {
  it("lehnt alte Ereignisse ab", () => {
    const now = Date.now();
    expect(isFresh(Math.floor(now / 1000), now)).toBe(true);
    expect(isFresh(Math.floor((now - 3_600_000) / 1000), now)).toBe(false);
  });
});
