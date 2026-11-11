/**
 * Deterministische Erkennung von Absichten, die NICHT dem Modell überlassen werden:
 * Abmeldung, Zustimmung/Ablehnung auf Rückfragen des Servers, Gesundheitsthemen.
 * Bewusst konservativ: im Zweifel keine Erkennung.
 */

// JavaScript-\\b kennt keine Umlaute – daher Unicode-bewusste Wortgrenzen.
const WB = "(?:(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}]))";

/** Ersetzt \\b in einem Muster durch Unicode-Wortgrenzen und setzt das u-Flag. */
export function u(pattern: RegExp | string): RegExp {
  const source = typeof pattern === "string" ? pattern : pattern.source;
  const flags = typeof pattern === "string" ? "" : pattern.flags.replace("u", "");
  return new RegExp(source.replaceAll("\\b", WB), `${flags}u`);
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[„“"'’`´]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const OPT_OUT_PATTERNS = [
  /\bkeine (weiteren |weitere )?(nachrichten|erinnerung(en)?|werbung|infos|informationen)\b/,
  /\b(nicht mehr|nie wieder) (anschreiben|schreiben|kontaktieren|benachrichtigen)\b/,
  /\bschreib(t)? mir nicht mehr\b/,
  /\b(abmelden|abbestellen|abmeldung)\b/,
  /\bopt[- ]?out\b/,
  /^(stop|stopp)\b[.!]?$/,
  // Englisch
  /\b(unsubscribe|opt me out|remove me)\b/,
  /\b(no more|stop sending( me)?|don'?t send( me)?( any)?( more)?) (messages|texts|reminders|ads|advertising|marketing)\b/,
  /\b(do not|don'?t|stop) (message|text|contact|write( to)?) me\b/,
  // Türkisch
  /^(dur|durdur|iptal)\b[.!]?$/,
  /\b(mesaj|bildirim|reklam) (atmayın|atma|göndermeyin|gönderme|istemiyorum)\b/,
  /\b(bana )?(artık )?yazmayın\b/,
  /\babonelikten çık\w*\b/,
  // Russisch
  /^(стоп|хватит)\b[.!]?$/,
  /\b(отпис\w+|отпишите\w*)\b/,
  /\b(больше )?не (пишите|пиши|присылайте|отправляйте|беспокойте)\b/,
  /\bне хочу (больше )?(получать )?(сообщени\w+|рассылк\w+|реклам\w+)\b/,
  // Polnisch
  /\b(wypisz\w*|rezygnuję z wiadomości)\b/,
  /\b(proszę )?(już )?(do mnie )?nie (pisz|piszcie|pisać|wysyłaj|wysyłajcie|wysyłać)\b/,
  /\bnie chcę (więcej |już )?(wiadomości|reklam\w*|powiadomień)\b/,
  // Ukrainisch
  /\b(відпис\w+|відпишіть\w*)\b/,
  /\b(більше )?не (пишіть|пиши|надсилайте|турбуйте)\b/,
  /\bне хочу (більше )?(отримувати )?(повідомлен\w+|розсилк\w+|реклам\w+)\b/,
  // Arabisch
  /^(توقف|قف|إيقاف|ايقاف)[.! ]*$/,
  /(إلغاء|الغاء) (الاشتراك|الإشتراك)/,
  /لا (ترسل|ترسلوا|تراسلني|تراسلوني|تكتب|تكتبوا)/,
  /لا أريد (رسائل|المزيد من الرسائل|إعلانات)/,
].map(u);

/** Ausdrücklicher Widerspruch gegen weitere (initiative) Nachrichten. */
export function isOptOut(text: string): boolean {
  const t = normalize(text);
  if (t.length > 300) return false;
  // „Vertrag abmelden“/„kündigen“ ist kein Nachrichten-Widerspruch
  if (u(/\b(mitgliedschaft|vertrag|kurs|termin)\b.*\b(abmelden|kündigen)\b/).test(t)) return false;
  return OPT_OUT_PATTERNS.some((p) => p.test(t));
}

// Zustimmung/Ablehnung in den weiteren unterstützten Sprachen (en, tr, ru, pl, ar, uk) – ebenso streng am Satzanfang
const YES_INTL = u(/^(yes please|yeah|yep|sure|of course|please do|confirm|confirmed|evet|tamam|olur|tabii|tabi|lütfen|да|ага|конечно|хорошо|давайте|подтверждаю|tak|jasne|oczywiście|dobrze|potwierdzam|poproszę|так|звичайно|добре|гаразд|підтверджую|نعم|أجل|اجل|تمام|موافق|أكيد|اكيد|طبعا|طبعًا)\b/);
const NO_INTL = u(/^(no thanks|no thank you|nope|not now|hayır|yok|istemiyorum|нет|не надо|не нужно|nie|nie trzeba|nie dziękuję|ні|не треба|не потрібно|لا|كلا|لا شكرا|لا شكرًا)\b/);

const YES = u(/^(ja|jaa+|jo|jep|yes|ok|okay|okey|gern|gerne|klar|sicher|passt|bitte|ja bitte|ja gerne|ja gern|gerne doch|auf jeden fall|einverstanden|mach das|machen wir|super|perfekt|genau|stimmt|bestätigt?|ich bestätige)\b/);
const NO = u(/^(nein|nee|ne|no|nö|lieber nicht|nicht nötig|danke nein|nein danke|kein bedarf|abbrechen)\b/);

export function isAffirmative(text: string): boolean {
  const t = normalize(text).replace(/[.!,]+$/g, "");
  if (NO.test(t) || NO_INTL.test(t)) return false;
  return (YES.test(t) || YES_INTL.test(t)) && t.split(" ").length <= 8;
}

export function isNegative(text: string): boolean {
  const t = normalize(text).replace(/[.!,]+$/g, "");
  return (NO.test(t) || NO_INTL.test(t)) && t.split(" ").length <= 8;
}

// Auch Komposita („Rückenschmerzen“, „Knie-OP“) – daher Stämme ohne führende Wortgrenze.
const HEALTH = u(/(schmerz|verletz|bandscheib|operation|\bop\b|schwanger|medikament|diagnose|\barzt|ärzt|\bkrank|herzprobleme|herzerkrank|herzinfarkt|blutdruck|diabetes|asthma|\breha\b|physiothera|therapie|depression|essstörung|bandriss|kreuzband|arthrose|hernie|\bknie)/);

// Dieselbe Vorsicht in den weiteren Sprachen. Je Sprache eigene Stämme, damit z. B. polnisch „chor…“ kein deutsches „Chor“ trifft.
const HEALTH_INTL: Record<string, RegExp> = {
  en: u(/\b(pains?|painful|aches?|hurts?|injur\w+|surgery|operation|pregnan\w+|medication\w*|medicine|diagnos\w+|doctor|illness|sick|heart (problem|condition|attack)\w*|blood pressure|diabet\w+|asthma|therapy|physio\w*|depress\w+|herni\w+)\b/),
  tr: u(/(ağrı|sakatl|ameliyat|hamile|ilaç|teşhis|doktor|hastalı|hastayım|kalp|tansiyon|diyabet|şeker hastası|astım|terapi|depresyon|fıtık)/),
  ru: u(/(боль|болит|болят|травм|операци|беремен|лекарств|диагноз|врач|болезн|болею|сердц|давлени|диабет|астм|терапи|депресс|грыж)/),
  pl: u(/(\bból|boli\b|bolą|kontuzj|operacj|ciąż|\bleki\b|leków|lekarstw|diagnoz|lekarz|chorob|chory\b|chora\b|choruj|serc|ciśnieni|cukrzyc|astm|terapi|depresj|przepuklin)/),
  uk: u(/(біль|болить|болять|травм|операці|вагітн|ліки|ліків|діагноз|лікар|хвор|серц|тиск|діабет|астм|терапі|депресі|гриж)/),
  ar: /(ألم|الم\b|وجع|إصابة|اصابة|عملية جراحية|جراحة|حامل|دواء|أدوية|تشخيص|طبيب|دكتور|مرض|مريض|القلب|ضغط الدم|سكري|ربو|علاج|اكتئاب)/u,
};

/**
 * Mögliche Gesundheitsangaben (besondere Kategorie, Art. 9 DSGVO) im Freitext.
 * Geprüft wird immer deutsch, dazu die Sprache des Gesprächs (falls bekannt) – ohne Angabe alle Sprachen.
 */
export function mentionsHealth(text: string, language?: string): boolean {
  const t = normalize(text);
  if (HEALTH.test(t)) return true;
  if (language === "de") return false;
  const extra = language && HEALTH_INTL[language] ? [HEALTH_INTL[language]] : language ? [] : Object.values(HEALTH_INTL);
  return extra.some((re) => re.test(t));
}

const HANDOFF = u(/\b(mitarbeiter\w*|mensch(en)?|person|jemand(em)?|team|rückruf|zurückrufen|anrufen|persönlich|chef\w*|beschwer\w*|kündig\w*|vertragsänderung|lastschrift|rechnung|zahlung\w*)\b/);
const HANDOFF_VERB = u(/\b(sprech\w*|rede\w*|verbind\w*|weiterleit\w*|meld\w*|anruf\w*|rückruf\w*|kontakt\w*|übergeb\w*|beschwer\w*|kündig\w*|zahlung\w*|rechnung|lastschrift|vertragsänderung)\b/);

/** Wunsch nach einem Menschen bzw. Themen, die laut Regeln an das Team gehen. */
export function wantsHuman(text: string): boolean {
  const t = normalize(text);
  return HANDOFF.test(t) && HANDOFF_VERB.test(t);
}

export function isGreetingOnly(text: string): boolean {
  return /^(hallo|hi|hey|moin|servus|guten (morgen|tag|abend)|grüß dich|hallöchen)[!. ]*$/u.test(normalize(text));
}
