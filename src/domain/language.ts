/**
 * Sprache der Kundin – deterministisch erkannt (Schrift und häufige Wörter), nie vom Modell.
 * Bewusst vorsichtig: Kurze oder mehrdeutige Nachrichten („ok“, „2“) ändern die gespeicherte Sprache nicht.
 */
export const LANGUAGES = ["de", "en", "tr", "ru", "pl", "ar", "uk"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Namen für Oberfläche und Modellanweisung. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  de: "Deutsch",
  en: "Englisch",
  tr: "Türkisch",
  ru: "Russisch",
  pl: "Polnisch",
  ar: "Arabisch",
  uk: "Ukrainisch",
};

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

const WORDS: Record<"de" | "en" | "tr" | "pl", string[]> = {
  de: "ich und der die das ist nicht ein eine möchte habt ihr wann wie was bitte danke hallo für mit kann gibt es wir morgen heute uhr zu am um guten tag kostet sind noch auch gerne gern einen buchen absagen".split(" "),
  en: "the you is are does have would like want what when how much please thanks thank hello hi appointment book can for and open price my tomorrow today it need cancel good morning there your this that with of on at me unsubscribe messages more anymore don any".split(" "),
  tr: "merhaba selam bir ve için mi mı mu mü ne zaman nasıl kaç lütfen teşekkürler teşekkür randevu istiyorum var yok açık fiyat bugün yarın saat evet hayır ben siz almak kadar günaydın iyi günler".split(" "),
  pl: "cześć dzień dobry czy jest są na ile kiedy jak proszę dziękuję chcę chciałbym chciałabym wizytę można jutro dziś dzisiaj się nie tak mam jestem umówić godzinie kosztuje".split(" "),
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v)])) as Record<keyof typeof WORDS, Set<string>>;
const SPECIAL: [keyof typeof WORDS, RegExp][] = [
  ["tr", /[ğışİ]/u],
  ["pl", /[łąęśźżćń]/u],
  ["de", /[äß]/u],
];

const RU_WORDS = new Set("привет спасибо пожалуйста что как это можно хочу есть мне здравствуйте когда сколько записаться да нет или на завтра сегодня".split(" "));
const UK_WORDS = new Set("привіт дякую будь ласка що як це можна хочу є мені добрий день коли скільки записатися так ні або на завтра сьогодні".split(" "));

export function detectLanguage(text: string): Language | undefined {
  const t = text.toLowerCase().normalize("NFKC");
  const letters = (re: RegExp) => (t.match(re) ?? []).length;
  if (letters(/[؀-ۿ]/gu) >= 2) return "ar";

  const tokens = t.split(/[^\p{L}]+/u).filter(Boolean);
  if (letters(/[Ѐ-ӿ]/gu) >= 2) {
    if (/[іїєґ]/u.test(t)) return "uk";
    if (/[ыэъё]/u.test(t)) return "ru";
    const ru = tokens.filter((w) => RU_WORDS.has(w)).length;
    const uk = tokens.filter((w) => UK_WORDS.has(w)).length;
    return uk > ru ? "uk" : "ru";
  }

  const scores = (Object.keys(SETS) as (keyof typeof WORDS)[]).map((lang) => {
    let score = tokens.filter((w) => SETS[lang].has(w)).length;
    if (SPECIAL.some(([l, re]) => l === lang && re.test(t))) score += 1;
    return { lang, score };
  });
  scores.sort((x, y) => y.score - x.score);
  const [best, second] = scores;
  // eindeutig: mindestens zwei Treffer und klar vor der zweitbesten Sprache
  if (best.score >= 2 && best.score > second.score) return best.lang;
  // sehr kurze Nachricht mit genau einem eindeutigen Wort („Hello“, „Merhaba“, „Cześć“)
  if (tokens.length <= 2 && best.score === 1 && second.score === 0 && !["hi", "ok", "tag", "tak", "ne", "var", "on", "am", "um", "it"].includes(tokens[0])) return best.lang;
  return undefined;
}

const LOCALE: Record<Language, string> = { de: "de-DE", en: "en-GB", tr: "tr-TR", ru: "ru-RU", pl: "pl-PL", ar: "ar", uk: "uk-UA" };

/** Termin in der Sprache der Kundin, z. B. „Friday, 13 November, 17:00“ (Zeitzone des Betriebs). */
export function formatWhenIn(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(LOCALE[language], {
    timeZone: "Europe/Berlin",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    // 24-Stunden-Uhr wie im Betrieb, westliche Ziffern wie in Preisen und Adressen
    hourCycle: "h23",
    numberingSystem: "latn",
  }).format(date);
}
