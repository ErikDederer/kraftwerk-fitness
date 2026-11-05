/** Kanäle, die eine Studio-Inhaberin selbst verbindet (eine Karte je Kanal). */
export const CHANNEL_KEYS = ["whatsapp", "instagram", "facebook", "web"] as const;
export type ChannelKey = (typeof CHANNEL_KEYS)[number];

export const CHANNEL_CARD: Record<ChannelKey, { title: string; text: string; chatwootPage: string }> = {
  whatsapp: { title: "WhatsApp", text: "Kund·innen schreiben dir über deine WhatsApp-Nummer.", chatwootPage: "whatsapp" },
  instagram: { title: "Instagram", text: "Direktnachrichten an dein Instagram-Profil.", chatwootPage: "instagram" },
  facebook: { title: "Messenger", text: "Nachrichten an deine Facebook-Seite.", chatwootPage: "facebook" },
  web: { title: "Website-Chat", text: "Ein Chatfenster auf deiner eigenen Website.", chatwootPage: "website" },
};

export function isChannelKey(v: unknown): v is ChannelKey {
  return typeof v === "string" && (CHANNEL_KEYS as readonly string[]).includes(v);
}

/** Chatwoot-Inbox-Typ → Kanal-Karte (andere Inbox-Typen zählen nicht). */
export function channelOfInboxType(channelType: string | null | undefined): ChannelKey | null {
  switch (channelType) {
    case "Channel::Whatsapp":
      return "whatsapp";
    case "Channel::Instagram":
      return "instagram";
    case "Channel::FacebookPage":
      return "facebook";
    case "Channel::WebWidget":
      return "web";
    default:
      return null;
  }
}

/** Einbettungscode für den Website-Chat (eine Zeile pro Website, vor `</body>`). */
export function widgetSnippet(inboxBaseUrl: string, websiteToken: string): string {
  const base = inboxBaseUrl.replace(/\/$/, "");
  // JSON-String + „<“ maskiert: Werte können den Script-Block nicht verlassen
  const js = (v: string) => JSON.stringify(v).replace(/</g, "\\u003c");
  return [
    "<script>",
    "  (function (d, t) {",
    `    var BASE_URL = ${js(base)};`,
    "    var g = d.createElement(t), s = d.getElementsByTagName(t)[0];",
    '    g.src = BASE_URL + "/packs/js/sdk.js";',
    "    g.async = true;",
    "    s.parentNode.insertBefore(g, s);",
    "    g.onload = function () {",
    `      window.chatwootSDK.run({ websiteToken: ${js(websiteToken)}, baseUrl: BASE_URL });`,
    "    };",
    '  })(document, "script");',
    "</script>",
  ].join("\n");
}

/** Kurzanleitungen: wohin der Code in gängigen Baukästen gehört. */
export const WEBSITE_GUIDES: { name: string; steps: string }[] = [
  { name: "WordPress", steps: "Plugin „WPCode“ installieren → Code-Snippets → Kopfzeile & Fußzeile → Code in „Fußzeile“ einfügen → Speichern." },
  { name: "Wix", steps: "Einstellungen → Benutzerdefinierter Code → „+ Code hinzufügen“ → Code einfügen → „Alle Seiten“, Position „Body – Ende“ → Anwenden." },
  { name: "Jimdo", steps: "Einstellungen → Kopfbereich bearbeiten (Jimdo Creator) bzw. Einstellungen → Code einbinden (Jimdo Dolphin) → Code einfügen → Speichern." },
];

/** Fiktive Konten für die Demo (keine echten Nummern oder Profile; +49 30 23125 xxx ist für Medien reserviert). */
export const DEMO_ACCOUNTS: Record<ChannelKey, string> = {
  whatsapp: "+49 30 23125 000",
  instagram: "@demostudio.nord",
  facebook: "Demo-Studio Nord",
  web: "demo-studio-nord.example",
};
