import { describe, expect, it } from "vitest";
import { CHANNEL_KEYS, channelOfInboxType, isChannelKey, widgetSnippet } from "@/domain/channels";

describe("Kanal-Karten", () => {
  it("ordnet Chatwoot-Inbox-Typen den vier Karten zu", () => {
    expect(channelOfInboxType("Channel::Whatsapp")).toBe("whatsapp");
    expect(channelOfInboxType("Channel::Instagram")).toBe("instagram");
    expect(channelOfInboxType("Channel::FacebookPage")).toBe("facebook");
    expect(channelOfInboxType("Channel::WebWidget")).toBe("web");
    expect(channelOfInboxType("Channel::Email")).toBeNull();
    expect(channelOfInboxType(undefined)).toBeNull();
    expect(CHANNEL_KEYS).toHaveLength(4);
    expect(isChannelKey("web")).toBe(true);
    expect(isChannelKey("email")).toBe(false);
  });

  it("Website-Code enthält Adresse und Token, sicher als JSON-String eingebettet", () => {
    const code = widgetSnippet("https://inbox.example/", "abcDEF123_-x");
    expect(code).toContain('var BASE_URL = "https://inbox.example";');
    expect(code).toContain('websiteToken: "abcDEF123_-x"');
    expect(code.startsWith("<script>")).toBe(true);
    expect(code.trim().endsWith("</script>")).toBe(true);
    const evil = widgetSnippet('https://x"</script><script>alert(1)', "t");
    expect(evil).toContain('"https://x\\"\\u003c/script>\\u003cscript>alert(1)"');
    expect(evil.match(/<\/script>/g)).toHaveLength(1);
  });
});
