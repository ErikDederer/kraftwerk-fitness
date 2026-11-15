import { describe, expect, it } from "vitest";
import { buildContextMessage } from "@/assistant/prompt";
import { isAffirmative, isNegative, isOptOut, mentionsHealth } from "@/domain/intents";
import { detectLanguage, formatWhenIn, LANGUAGES } from "@/domain/language";
import { customerTexts, disclosure } from "@/domain/voice";

describe("Sprache erkennen", () => {
  it.each([
    ["Hallo, ich möchte einen Termin buchen", "de"],
    ["Wann habt ihr geöffnet?", "de"],
    ["Hello, I would like to book an appointment", "en"],
    ["What are your opening hours?", "en"],
    ["Merhaba, randevu almak istiyorum", "tr"],
    ["Yarın saat kaçta açıksınız?", "tr"],
    ["Здравствуйте, можно записаться на завтра?", "ru"],
    ["Сколько это стоит?", "ru"],
    ["Dzień dobry, chciałabym umówić wizytę", "pl"],
    ["Ile kosztuje strzyżenie?", "pl"],
    ["مرحبا، أريد حجز موعد", "ar"],
    ["Добрий день, чи можна записатися на завтра?", "uk"],
    ["Скільки це коштує?", "uk"],
    ["Hello", "en"],
    ["Merhaba", "tr"],
    ["Cześć", "pl"],
  ])("%s → %s", (text, lang) => {
    expect(detectLanguage(text)).toBe(lang);
  });

  it.each(["ok", "2", "Ja", "17:30", "👍", "Hi", "Anna", "Termin", "ne"])("mehrdeutig: „%s“ ändert die Sprache nicht", (text) => {
    expect(detectLanguage(text)).toBeUndefined();
  });
});

describe("Abmeldung in allen Sprachen (deterministisch)", () => {
  it.each([
    "Stopp",
    "Bitte keine weiteren Nachrichten",
    "STOP",
    "Please unsubscribe me",
    "Don't message me anymore",
    "no more messages please",
    "Dur",
    "Lütfen bana mesaj atmayın",
    "Artık yazmayın",
    "Стоп",
    "Больше не пишите мне",
    "Отпишите меня",
    "Proszę do mnie nie pisać",
    "Nie chcę więcej wiadomości",
    "Wypisz mnie",
    "Більше не пишіть мені",
    "Відпишіть мене",
    "توقف",
    "إلغاء الاشتراك",
    "لا ترسلوا لي رسائل",
  ])("%s", (text) => {
    expect(isOptOut(text)).toBe(true);
  });

  it.each(["Can you stop by tomorrow?", "Nie mogę jutro", "Не могу завтра", "Yarın gelemem", "Ich möchte meinen Termin abmelden"])("kein Widerspruch: %s", (text) => {
    expect(isOptOut(text)).toBe(false);
  });
});

describe("Ja/Nein in allen Sprachen", () => {
  it.each(["Yes", "yes please", "Evet", "Tamam", "Да", "Конечно", "Tak", "Oczywiście", "Так", "Добре", "نعم", "تمام"])("Ja: %s", (text) => {
    expect(isAffirmative(text)).toBe(true);
    expect(isNegative(text)).toBe(false);
  });
  it.each(["No", "no thanks", "Hayır", "Нет", "Nie", "Nie dziękuję", "Ні", "لا"])("Nein: %s", (text) => {
    expect(isNegative(text)).toBe(true);
    expect(isAffirmative(text)).toBe(false);
  });
});

describe("Gesundheitsangaben in der Sprache des Gesprächs", () => {
  it.each([
    ["I have back pain after my surgery", "en"],
    ["Sırt ağrım var", "tr"],
    ["У меня болит спина после операции", "ru"],
    ["Mam ból pleców po operacji", "pl"],
    ["У мене болить спина", "uk"],
    ["عندي ألم في الظهر", "ar"],
    ["Ich habe Rückenschmerzen", "ru"],
  ])("%s", (text, lang) => {
    expect(mentionsHealth(text, lang)).toBe(true);
  });
  it("Unverdächtiges bleibt unverdächtig", () => {
    expect(mentionsHealth("I want to book a painting class in Spain", "en")).toBe(false);
    expect(mentionsHealth("Wir singen im Chor", "de")).toBe(false);
    expect(mentionsHealth("Chciałbym umówić wizytę", "pl")).toBe(false);
  });
});

describe("Feste Texte", () => {
  const voice = { businessName: "Studio Nord", assistantName: "Tresa", addressForm: "du" as const };
  it("KI-Hinweis, Abmeldung und Übergabe gibt es in jeder Sprache – mit Namen der Assistenz und des Betriebs", () => {
    const german = customerTexts(voice, "de");
    for (const lang of LANGUAGES) {
      const d = disclosure(voice, lang);
      expect(d, lang).toContain("Tresa");
      expect(d, lang).toContain("Studio Nord");
      expect(d, lang).toMatch(/KI|AI|yapay zekâ|ИИ|ШІ|ذكاء اصطناعي/);
      const t = customerTexts(voice, lang);
      for (const key of ["optOutConfirmation", "healthReply", "assistantOff", "failure", "handoff"] as const) {
        expect(t[key].length, `${lang}.${key}`).toBeGreaterThan(20);
        if (lang !== "de") expect(t[key], `${lang}.${key}`).not.toBe(german[key]);
      }
    }
  });

  it("Modellkontext nennt die Sprache – nur wenn sie nicht Deutsch ist", () => {
    const base = { today: "2026-11-11", nowLabel: "Mittwoch, 11. November 2026, 12:00", state: {}, availableTools: [], resourceNames: [] };
    expect(buildContextMessage({ ...base, language: "tr" })).toMatch(/Sprache der Kundin: Türkisch \(tr\)\. Antworte ausschließlich in dieser Sprache/);
    expect(buildContextMessage({ ...base, language: "de" })).not.toMatch(/Sprache der Kundin/);
    expect(buildContextMessage(base)).not.toMatch(/Sprache der Kundin/);
  });
});

describe("Proaktive Texte in allen Sprachen", () => {
  const voice = { businessName: "Studio Nord", assistantName: "Tresa", addressForm: "du" as const };
  const render = (t: ReturnType<typeof customerTexts>) =>
    [
      t.consentQuestion, t.consentConfirmed, t.consentDeclined, t.consentNotPossible, t.membershipLink("https://x.test/a"), t.bookingLink("https://x.test/b"),
      t.depositLink("https://x.test/c", "20,00 €", "16:30"), t.depositPaid("X"), t.depositExpired("X"), t.depositLate, ...Object.values(t.membershipStatus), t.reminder,
      t.bookingReminder("X"), t.waitlistOffer("X", 2), t.reviewConsentQuestion, t.reviewConsentYes, t.reviewConsentNo, t.reviewRequest("https://x.test/d"),
    ];
  it("jede Sprache hat jeden Text – mit KI-Hinweis, Links und Platzhaltern an ihrem Platz, nie deutsch", () => {
    const german = render(customerTexts(voice, "de"));
    for (const lang of LANGUAGES.filter((l) => l !== "de")) {
      const t = customerTexts(voice, lang);
      const texts = render(t);
      texts.forEach((x, i) => {
        expect(x.length, `${lang} #${i}`).toBeGreaterThan(10);
        expect(x, `${lang} #${i}`).not.toBe(german[i]);
      });
      expect(t.bookingReminder("Probetraining, X"), lang).toMatch(/Tresa[\s\S]*Studio Nord[\s\S]*Probetraining, X/);
      expect(t.waitlistOffer("X", 2), lang).toMatch(/\b2\b/);
      for (const [fn, url] of [[t.depositLink("https://pay.test/z", "20,00 €", "16:30"), "https://pay.test/z"], [t.reviewRequest("https://rev.test/z"), "https://rev.test/z"], [t.bookingLink("https://book.test/z"), "https://book.test/z"]] as const) {
        expect(fn, lang).toContain(url);
      }
      expect(t.depositLink("u", "20,00 €", "16:30"), lang).toMatch(/20,00 €[\s\S]*16:30/);
    }
  });

  it("Datum in der Sprache der Kundin, Uhrzeit des Betriebs", () => {
    const d = new Date("2026-11-13T16:00:00Z"); // 17:00 in Berlin
    expect(formatWhenIn(d, "en")).toMatch(/Friday.*13 November.*17:00/);
    expect(formatWhenIn(d, "tr")).toMatch(/Kasım.*Cuma.*17:00|13 Kasım.*17:00/);
    expect(formatWhenIn(d, "ru")).toMatch(/13 ноября.*17:00/);
    expect(formatWhenIn(d, "ar")).toMatch(/17:00/);
  });
});
