/**
 * Betriebsspezifische Stimme der Assistenz. Alle festen Kundentexte entstehen hier –
 * abhängig von Name des Betriebs, Name der Assistenz und Anrede (du/Sie).
 */
import type { Language } from "@/domain/language";
import { EXTRA_TEXTS } from "@/domain/voice-translations";

export type AddressForm = "du" | "sie";

export type BusinessVoice = {
  businessName: string;
  assistantName: string;
  addressForm: AddressForm;
};

export const DEFAULT_ASSISTANT_NAME = "Tresa";

export function disclosure(v: BusinessVoice, language: Language = "de"): string {
  if (language !== "de") return TRANSLATED[language](v).disclosure;
  return `Hallo, ich bin ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}.`;
}

/** Feste Servertexte, die es in jeder unterstützten Sprache gibt (KI-Hinweis, Abmeldung, Übergabe, Sicherheitsnetze). */
type CoreTexts = Pick<CustomerTexts, "optOutConfirmation" | "healthReply" | "assistantOff" | "failure" | "handoff"> & {
  disclosure: string;
  /** Nur Demo-Modell: ehrlicher Hinweis, dass die Demo inhaltlich nur Deutsch kann */
  demoGermanOnly: string;
};

const TRANSLATED: Record<Exclude<Language, "de">, (v: BusinessVoice) => CoreTexts> = {
  en: (v) => ({
    disclosure: `Hello, I'm ${v.assistantName}, the digital assistant (AI) of ${v.businessName}.`,
    optOutConfirmation: "All right – we won't send you any more messages on our own. If you write to us, we're of course happy to reply.",
    healthReply: "Thank you for sharing that. I can't give advice on health questions – please talk to your doctor about it. Shall I connect you with our team?",
    assistantOff: "Thanks for your message! Our team will get back to you here in the chat.",
    failure: "Sorry, I couldn't process your message just now. I'm passing it on to our team.",
    handoff: "I'm passing your request on to our team. Someone will get back to you here in the chat – usually during our opening hours.",
    demoGermanOnly: "In this demo I can only help in German for now. Shall I connect you with our team?",
  }),
  tr: (v) => ({
    disclosure: `Merhaba, ben ${v.assistantName}, ${v.businessName} işletmesinin dijital asistanıyım (yapay zekâ).`,
    optOutConfirmation: "Tamam – size kendiliğimizden başka mesaj göndermeyeceğiz. Bize yazarsanız elbette memnuniyetle yanıtlarız.",
    healthReply: "Bunu paylaştığınız için teşekkürler. Sağlık konularında tavsiye veremem – lütfen bunu doktorunuzla görüşün. Sizi ekibimize bağlayayım mı?",
    assistantOff: "Mesajınız için teşekkürler! Ekibimiz size buradan, sohbet üzerinden dönüş yapacak.",
    failure: "Üzgünüm, mesajınızı şu anda işleyemedim. Ekibimize iletiyorum.",
    handoff: "Talebinizi ekibimize iletiyorum. Biri size buradan, sohbet üzerinden dönüş yapacak – genellikle çalışma saatlerimiz içinde.",
    demoGermanOnly: "Bu demoda şimdilik yalnızca Almanca yardımcı olabiliyorum. Sizi ekibimize bağlayayım mı?",
  }),
  ru: (v) => ({
    disclosure: `Здравствуйте, я ${v.assistantName}, цифровой ассистент (ИИ) компании ${v.businessName}.`,
    optOutConfirmation: "Хорошо – мы больше не будем писать вам по собственной инициативе. Если вы напишете нам, мы, конечно, с радостью ответим.",
    healthReply: "Спасибо, что поделились. По вопросам здоровья я не могу давать рекомендации – пожалуйста, обсудите это с врачом. Соединить вас с нашей командой?",
    assistantOff: "Спасибо за сообщение! Наша команда ответит вам здесь, в чате.",
    failure: "Извините, сейчас мне не удалось обработать ваше сообщение. Я передаю его нашей команде.",
    handoff: "Я передаю ваш вопрос нашей команде. Вам ответят здесь, в чате, – как правило, в часы работы.",
    demoGermanOnly: "В этой демоверсии я пока могу помочь только на немецком. Соединить вас с нашей командой?",
  }),
  pl: (v) => ({
    disclosure: `Dzień dobry, jestem ${v.assistantName}, cyfrowa asystentka (AI) firmy ${v.businessName}.`,
    optOutConfirmation: "W porządku – nie będziemy już wysyłać do Ciebie wiadomości z własnej inicjatywy. Jeśli do nas napiszesz, oczywiście chętnie odpowiemy.",
    healthReply: "Dziękuję, że o tym piszesz. W sprawach zdrowotnych nie mogę udzielać porad – porozmawiaj o tym, proszę, z lekarzem. Czy połączyć Cię z naszym zespołem?",
    assistantOff: "Dziękujemy za wiadomość! Nasz zespół odpowie tutaj, na czacie.",
    failure: "Przepraszam, nie udało mi się teraz przetworzyć Twojej wiadomości. Przekazuję ją naszemu zespołowi.",
    handoff: "Przekazuję Twoją sprawę naszemu zespołowi. Ktoś odpowie tutaj, na czacie – zwykle w godzinach otwarcia.",
    demoGermanOnly: "W tej wersji demo mogę na razie pomóc tylko po niemiecku. Czy połączyć Cię z naszym zespołem?",
  }),
  ar: (v) => ({
    disclosure: `مرحبًا، أنا ${v.assistantName}، المساعد الرقمي (ذكاء اصطناعي) لدى ${v.businessName}.`,
    optOutConfirmation: "حسنًا – لن نرسل إليك أي رسائل أخرى من تلقاء أنفسنا. وإذا راسلتنا فسنردّ عليك بكل سرور.",
    healthReply: "شكرًا لمشاركتك ذلك. لا أستطيع تقديم نصائح في المسائل الصحية – يُرجى استشارة طبيبك. هل أوصلك بفريقنا؟",
    assistantOff: "شكرًا على رسالتك! سيتواصل معك فريقنا هنا في المحادثة.",
    failure: "عذرًا، لم أتمكن من معالجة رسالتك الآن. سأحوّلها إلى فريقنا.",
    handoff: "سأحوّل طلبك إلى فريقنا. سيتواصل معك أحد أعضاء الفريق هنا في المحادثة – عادةً خلال ساعات العمل.",
    demoGermanOnly: "في هذا العرض التجريبي أستطيع المساعدة باللغة الألمانية فقط حاليًا. هل أوصلك بفريقنا؟",
  }),
  uk: (v) => ({
    disclosure: `Вітаю, я ${v.assistantName}, цифровий асистент (ШІ) компанії ${v.businessName}.`,
    optOutConfirmation: "Гаразд – ми більше не писатимемо вам з власної ініціативи. Якщо ви напишете нам, ми, звісно, з радістю відповімо.",
    healthReply: "Дякую, що поділилися. Щодо питань здоров’я я не можу давати рекомендації – будь ласка, обговоріть це з лікарем. З’єднати вас із нашою командою?",
    assistantOff: "Дякуємо за повідомлення! Наша команда відповість вам тут, у чаті.",
    failure: "Вибачте, зараз мені не вдалося обробити ваше повідомлення. Я передаю його нашій команді.",
    handoff: "Я передаю ваше питання нашій команді. Вам відповідять тут, у чаті, – зазвичай у години роботи.",
    demoGermanOnly: "У цій демоверсії я поки що можу допомогти лише німецькою. З’єднати вас із нашою командою?",
  }),
};

/** Hinweis des Demo-Modells in der Sprache der Kundin (das Demo-Modell versteht inhaltlich nur Deutsch). */
export function demoGermanOnlyNote(language: Exclude<Language, "de">): string {
  return TRANSLATED[language]({ businessName: "", assistantName: "", addressForm: "du" }).demoGermanOnly;
}

export type CustomerTexts = {
  optOutConfirmation: string;
  healthReply: string;
  assistantOff: string;
  failure: string;
  handoff: string;
  consentQuestion: string;
  consentConfirmed: string;
  consentDeclined: string;
  consentNotPossible: string;
  membershipLink: (url: string) => string;
  bookingLink: (url: string) => string;
  /** Zahlungslink für die Anzahlung; `amount` z. B. „20,00 €“, `until` z. B. „16:30 Uhr“ */
  depositLink: (url: string, amount: string, until: string) => string;
  depositPaid: (what: string) => string;
  depositExpired: (what: string) => string;
  depositLate: string;
  membershipStatus: Record<"completed" | "sent" | "unknown" | "not_sent", string>;
  reminder: string;
  /** Erinnerung vor einer Buchung; `what` = Leistung und Zeitpunkt, z. B. „Probetraining, Freitag, 13. November, 17:00 Uhr (Jonas)“ */
  bookingReminder: (what: string) => string;
  /** Angebot von der Warteliste; `what` = Leistung, Zeitpunkt und Ressource */
  waitlistOffer: (what: string, holdHours: number) => string;
  reviewConsentQuestion: string;
  reviewConsentYes: string;
  reviewConsentNo: string;
  reviewRequest: (url: string) => string;
};

const DU = (v: BusinessVoice): CustomerTexts => ({
  optOutConfirmation:
    "Alles klar – wir senden dir keine weiteren Nachrichten von uns aus. Wenn du uns schreibst, antworten wir natürlich gern.",
  healthReply:
    "Danke, dass du das teilst. Zu gesundheitlichen Fragen kann ich keine Empfehlung geben – bitte sprich das mit deiner Ärztin oder deinem Arzt ab. Soll ich dich mit unserem Team verbinden?",
  assistantOff: "Danke für deine Nachricht! Unser Team meldet sich hier im Chat bei dir.",
  failure: "Entschuldige, ich konnte deine Nachricht gerade nicht verarbeiten. Ich gebe sie an unser Team weiter.",
  handoff:
    "Ich gebe dein Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei dir – in der Regel während unserer Öffnungszeiten.",
  consentQuestion:
    "Darf ich dich in 24 Stunden einmal kurz daran erinnern? Antworte einfach mit „Ja“ oder „Nein“. (Es bleibt bei dieser einen Erinnerung.)",
  consentConfirmed:
    "Alles klar, ich melde mich einmal in 24 Stunden. Du kannst jederzeit „Stopp“ schreiben, dann bleibt es bei keiner Nachricht.",
  consentDeclined: "Kein Problem – ich melde mich nicht von selbst. Bei Fragen schreib einfach hier.",
  consentNotPossible: "Danke! Eine Erinnerung ist in deinem Fall nicht vorgesehen. Bei Fragen schreib einfach hier.",
  membershipLink: (url) =>
    `Hier ist dein persönlicher Link zur Online-Anmeldung:\n${url}\nDer Vertrag wird direkt beim Anmeldeanbieter abgeschlossen.`,
  bookingLink: (url) => `Hier kannst du direkt online buchen – du siehst alle freien Zeiten:\n${url}`,
  depositLink: (url, amount, until) =>
    `Damit dein Termin fest ist, zahle bitte die Anzahlung von ${amount} bis ${until} über diesen sicheren Link (Stripe):\n${url}\nKommt sie nicht bis dahin, wird der Termin wieder freigegeben.`,
  depositPaid: (what) => `Danke, die Anzahlung ist eingegangen – ${what} ist jetzt fest gebucht. Wir freuen uns auf dich!`,
  depositExpired: (what) => `Die Anzahlung ist leider nicht rechtzeitig eingegangen, deshalb ist ${what} wieder freigegeben. Schreib mir gern, wenn du einen neuen Termin möchtest.`,
  depositLate: "Deine Anzahlung ist eingegangen – allerdings erst nach Ablauf der Frist, der Termin war schon freigegeben. Unser Team meldet sich bei dir wegen eines neuen Termins oder der Erstattung.",
  membershipStatus: {
    completed: "Laut unserem System ist deine Online-Anmeldung abgeschlossen. Willkommen bei uns!",
    sent: "Der Anmeldelink wurde dir geschickt. Eine Bestätigung über einen Abschluss liegt uns bisher nicht vor – falls du schon fertig bist, kann die Rückmeldung etwas dauern.",
    unknown: "Den aktuellen Stand deiner Anmeldung kann ich gerade nicht verlässlich sehen. Unser Team prüft das gern für dich.",
    not_sent: "Du hast von uns noch keinen Anmeldelink erhalten. Soll ich ihn dir schicken?",
  },
  reminder: `Hallo, hier ist noch einmal ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Du hattest dir gestern den Link zur Online-Anmeldung schicken lassen. Falls du dazu Fragen hast, antworte einfach hier. Dies ist die einzige Erinnerung – mit „Stopp“ erhältst du keine weiteren Nachrichten.`,
  bookingReminder: (what) =>
    `Hallo, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Kurze Erinnerung: ${what}. Wir freuen uns auf dich! Passt es doch nicht? Antworte einfach hier – ich verschiebe oder sage für dich ab.`,
  waitlistOffer: (what, holdHours) =>
    `Hallo, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Gute Nachricht von der Warteliste – es ist etwas frei geworden: ${what}. Soll ich das für dich buchen? Antworte einfach mit „Ja“. Der Platz ist ${holdHours} Stunden für dich reserviert.`,
  reviewConsentQuestion: "Noch eine kurze Frage: Darf ich dich nach deinem Termin einmal um eine Bewertung bitten? Antworte einfach mit „Ja“ oder „Nein“.",
  reviewConsentYes: "Danke! Ich melde mich nach dem Termin einmal mit dem Link. Mit „Stopp“ bleibt es bei keiner Nachricht.",
  reviewConsentNo: "Alles klar – ich frage nicht nach einer Bewertung.",
  reviewRequest: (url) =>
    `Hallo, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Danke für deinen Besuch! Wenn du magst, freuen wir uns über eine kurze Bewertung:\n${url}\nDas ist die einzige Nachricht dazu.`,
});

const SIE = (v: BusinessVoice): CustomerTexts => ({
  optOutConfirmation:
    "Alles klar – wir senden Ihnen keine weiteren Nachrichten von uns aus. Wenn Sie uns schreiben, antworten wir natürlich gern.",
  healthReply:
    "Danke, dass Sie das teilen. Zu gesundheitlichen Fragen kann ich keine Empfehlung geben – bitte sprechen Sie das mit Ihrer Ärztin oder Ihrem Arzt ab. Soll ich Sie mit unserem Team verbinden?",
  assistantOff: "Danke für Ihre Nachricht! Unser Team meldet sich hier im Chat bei Ihnen.",
  failure: "Entschuldigung, ich konnte Ihre Nachricht gerade nicht verarbeiten. Ich gebe sie an unser Team weiter.",
  handoff:
    "Ich gebe Ihr Anliegen an unser Team weiter. Jemand meldet sich hier im Chat bei Ihnen – in der Regel während unserer Öffnungszeiten.",
  consentQuestion:
    "Darf ich Sie in 24 Stunden einmal kurz daran erinnern? Antworten Sie einfach mit „Ja“ oder „Nein“. (Es bleibt bei dieser einen Erinnerung.)",
  consentConfirmed:
    "Alles klar, ich melde mich einmal in 24 Stunden. Sie können jederzeit „Stopp“ schreiben, dann bleibt es bei keiner Nachricht.",
  consentDeclined: "Kein Problem – ich melde mich nicht von selbst. Bei Fragen schreiben Sie einfach hier.",
  consentNotPossible: "Danke! Eine Erinnerung ist in Ihrem Fall nicht vorgesehen. Bei Fragen schreiben Sie einfach hier.",
  membershipLink: (url) =>
    `Hier ist Ihr persönlicher Link zur Online-Anmeldung:\n${url}\nDer Vertrag wird direkt beim Anmeldeanbieter abgeschlossen.`,
  bookingLink: (url) => `Hier können Sie direkt online buchen – Sie sehen alle freien Zeiten:\n${url}`,
  depositLink: (url, amount, until) =>
    `Damit Ihr Termin fest ist, zahlen Sie bitte die Anzahlung von ${amount} bis ${until} über diesen sicheren Link (Stripe):\n${url}\nKommt sie nicht bis dahin, wird der Termin wieder freigegeben.`,
  depositPaid: (what) => `Danke, die Anzahlung ist eingegangen – ${what} ist jetzt fest gebucht. Wir freuen uns auf Sie!`,
  depositExpired: (what) => `Die Anzahlung ist leider nicht rechtzeitig eingegangen, deshalb ist ${what} wieder freigegeben. Schreiben Sie mir gern, wenn Sie einen neuen Termin möchten.`,
  depositLate: "Ihre Anzahlung ist eingegangen – allerdings erst nach Ablauf der Frist, der Termin war schon freigegeben. Unser Team meldet sich bei Ihnen wegen eines neuen Termins oder der Erstattung.",
  membershipStatus: {
    completed: "Laut unserem System ist Ihre Online-Anmeldung abgeschlossen. Willkommen bei uns!",
    sent: "Der Anmeldelink wurde Ihnen geschickt. Eine Bestätigung über einen Abschluss liegt uns bisher nicht vor – falls Sie schon fertig sind, kann die Rückmeldung etwas dauern.",
    unknown: "Den aktuellen Stand Ihrer Anmeldung kann ich gerade nicht verlässlich sehen. Unser Team prüft das gern für Sie.",
    not_sent: "Sie haben von uns noch keinen Anmeldelink erhalten. Soll ich ihn Ihnen schicken?",
  },
  reminder: `Guten Tag, hier ist noch einmal ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Sie hatten sich gestern den Link zur Online-Anmeldung schicken lassen. Falls Sie dazu Fragen haben, antworten Sie einfach hier. Dies ist die einzige Erinnerung – mit „Stopp“ erhalten Sie keine weiteren Nachrichten.`,
  bookingReminder: (what) =>
    `Guten Tag, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Kurze Erinnerung: ${what}. Wir freuen uns auf Sie! Passt es doch nicht? Antworten Sie einfach hier – ich verschiebe oder sage für Sie ab.`,
  waitlistOffer: (what, holdHours) =>
    `Guten Tag, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Gute Nachricht von der Warteliste – es ist etwas frei geworden: ${what}. Soll ich das für Sie buchen? Antworten Sie einfach mit „Ja“. Der Platz ist ${holdHours} Stunden für Sie reserviert.`,
  reviewConsentQuestion: "Noch eine kurze Frage: Darf ich Sie nach Ihrem Termin einmal um eine Bewertung bitten? Antworten Sie einfach mit „Ja“ oder „Nein“.",
  reviewConsentYes: "Danke! Ich melde mich nach dem Termin einmal mit dem Link. Mit „Stopp“ bleibt es bei keiner Nachricht.",
  reviewConsentNo: "Alles klar – ich frage nicht nach einer Bewertung.",
  reviewRequest: (url) =>
    `Guten Tag, hier ist ${v.assistantName}, die digitale Assistenz (KI) von ${v.businessName}. Danke für Ihren Besuch! Wenn Sie mögen, freuen wir uns über eine kurze Bewertung:\n${url}\nDas ist die einzige Nachricht dazu.`,
});

/**
 * Feste Kundentexte in der Sprache des Gesprächs: alles, was der Server ohne Modell sendet (Abmeldung, Gesundheit,
 * Übergabe, Fehler, Erinnerungen, Warteliste, Anzahlung, Einwilligungsfragen, Bewertungsbitte). Alles Weitere
 * formuliert das Modell in der Sprache der Kundin. Die Anrede „Sie“ gibt es nur auf Deutsch.
 */
export function customerTexts(v: BusinessVoice, language: Language = "de"): CustomerTexts {
  const base = v.addressForm === "sie" ? SIE(v) : DU(v);
  if (language === "de") return base;
  const t = TRANSLATED[language](v);
  return { ...base, ...EXTRA_TEXTS[language](v), optOutConfirmation: t.optOutConfirmation, healthReply: t.healthReply, assistantOff: t.assistantOff, failure: t.failure, handoff: t.handoff };
}

/** Liest die Stimme defensiv aus einer Betriebszeile. */
export function voiceFromBusiness(row: {
  name?: string | null;
  assistant_name?: string | null;
  address_form?: string | null;
} | null | undefined): BusinessVoice {
  return {
    businessName: row?.name?.trim() || "uns",
    assistantName: row?.assistant_name?.trim() || DEFAULT_ASSISTANT_NAME,
    addressForm: row?.address_form === "sie" ? "sie" : "du",
  };
}
