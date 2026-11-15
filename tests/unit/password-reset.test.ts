import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/domain/team";
import { passwordResetDecision } from "@/server/auth/instance";

describe("Passwort vergessen: wem die Instanz einen Link schickt", () => {
  it("Echtbetrieb: echte Adressen ja, fiktive Demo-Adressen still nicht", () => {
    const prod = { isDemo: false, publicDemo: undefined };
    expect(passwordResetDecision(prod, "inhaberin@salon-beispiel.de")).toBe("send");
    expect(passwordResetDecision(prod, "inhaberin@studio-nord.test")).toBe("skip");
  });

  it("öffentliche Demo: nie", () => {
    expect(passwordResetDecision({ isDemo: true, publicDemo: { staffPassword: undefined } } as never, "a@b.de")).toBe("blocked");
  });

  it("Demo ohne öffentlichen Zugang (lokal, Test): ja", () => {
    expect(passwordResetDecision({ isDemo: true, publicDemo: undefined }, "inhaberin@studio-nord.test")).toBe("send");
  });
});

describe("Rückweg nach dem Code der Zwei-Faktor-Anmeldung", () => {
  it("nur genau /passwort/neu, keine Abwandlungen", () => {
    expect(safeNextPath("/passwort/neu")).toBe("/passwort/neu");
    expect(safeNextPath("/passwort/neu?x=1")).toBeNull();
    expect(safeNextPath("//passwort/neu")).toBeNull();
    expect(safeNextPath("https://evil.example/passwort/neu")).toBeNull();
  });
});

describe("E-Mail-Vorlage", () => {
  const template = readFileSync("supabase/templates/recovery.html", "utf8");
  const config = readFileSync("supabase/config.toml", "utf8");

  it("Link über die App mit token_hash (kein automatisch eingelöster Supabase-Link)", () => {
    expect(template).toContain("{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=recovery");
    expect(template).not.toContain("{{ .ConfirmationURL }}");
  });

  it("lokal eingetragen, Ziel in den erlaubten Redirect-URLs", () => {
    expect(config).toMatch(/\[auth\.email\.template\.recovery\][^[]*content_path = "\.\/supabase\/templates\/recovery\.html"/);
    expect(config).toContain('"http://localhost:3005/auth/bestaetigen"');
  });
});
