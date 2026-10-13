import { test as setup } from "@playwright/test";
import { login, STORAGE_STATE } from "./helpers";

setup("als Inhaberin anmelden", async ({ page }) => {
  await login(page);
  await page.context().storageState({ path: STORAGE_STATE });
});
