import { expect, test } from "@playwright/test";
import { newTestConversation, simSay } from "./helpers";

test("Testchat auf Englisch: KI-Hinweis und Übergabe in der Sprache der Kundin, Kundenkarte zeigt die Sprache", async ({ page }) => {
  const { sim } = await newTestConversation(page);
  await simSay(page, "Hello, do you offer gift vouchers for my sister?");
  await expect(sim.getByText(/Hello, I'm .*, the digital assistant \(AI\) of/)).toBeVisible();
  await expect(sim.getByText(/Shall I connect you with our team\?/)).toBeVisible();
  await simSay(page, "Yes please");
  await expect(sim.getByText(/I'm passing your request on to our team/)).toBeVisible();
  await page.keyboard.press("Escape");

  const card = page.getByRole("complementary", { name: "Kundenkarte" });
  await expect(card.getByText(/Englisch – die Assistentin antwortet in dieser Sprache/)).toBeVisible();
});

test("Testchat auf Arabisch: Abmeldung wird erkannt und auf Arabisch bestätigt", async ({ page }) => {
  const { sim } = await newTestConversation(page);
  await simSay(page, "لا ترسلوا لي رسائل");
  await expect(sim.getByText(/لن نرسل إليك أي رسائل أخرى/)).toBeVisible();
});
