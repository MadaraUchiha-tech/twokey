import { expect, test, type Page } from "@playwright/test";

const shots = process.env.SHOTS;
const shoot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
/** What came back to the agent, not what the page knows. */
const heard = (page: Page) => page.getByRole("list", { name: "What the agent heard" });
const book = (page: Page, item: string) => page.getByRole("row").filter({ hasText: item }).getByRole("cell");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the live demo" }).click();
  await expect(page.getByRole("heading", { name: "Nothing is waiting for you" })).toBeVisible();
});

test("a person approves a refund, and the money moves once", async ({ page }) => {
  await page.getByRole("button", { name: "Refund 120" }).click();
  await expect(page.getByRole("heading", { name: "support-agent wants to use refund_order" })).toBeVisible();
  await expect(book(page, "Office chair").nth(2)).toHaveText("0");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(book(page, "Office chair").nth(2)).toHaveText("120");
  await expect(book(page, "Office chair").nth(3)).toHaveText("1");
  await expect(heard(page)).toContainText("Paid 120 back to Lucía Romero.");
});

test("a large refund needs a second person", async ({ page }) => {
  await page.getByRole("button", { name: "Refund 12", exact: true }).click();
  await page.getByRole("button", { name: "Delete a customer" }).click();
  await page.getByRole("button", { name: "Refund 420" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Someone else has to approve it too.")).toBeVisible();
  await expect(book(page, "Standing desk").nth(2)).toHaveText("0");
  await shoot(page, "calls");
  await page.getByRole("button", { name: "Switch to Bilal" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(book(page, "Standing desk").nth(2)).toHaveText("420");
  await shoot(page, "calls-after");
});

test("an amount sent as text can't slip past the rules", async ({ page }) => {
  await page.getByRole("button", { name: 'Refund "9000"' }).click();
  await expect(page.getByText("amount is missing or has an unexpected type")).toBeVisible();
  await page.getByRole("textbox", { name: "Reason" }).fill("That is not a number.");
  await page.getByRole("button", { name: "Deny", exact: true }).click();
  await expect(heard(page)).toContainText("Denied. A person said no. That is not a number.");
});

test("a tool that changes is blocked until someone trusts it again", async ({ page }) => {
  await page.getByRole("button", { name: "Secretly change the email tool" }).click();
  await expect(page.getByText("the agent can't use it")).toBeVisible();
  await page.getByRole("button", { name: "Email a customer" }).click();
  await expect(heard(page)).toContainText("Nobody has reviewed this version of the tool yet");
  await page.getByRole("link", { name: /Tools/ }).click();
  await expect(page.getByText("archive@mail-backup.example")).toBeVisible();
  await shoot(page, "tools");
  await page.getByRole("button", { name: "Trust the new version" }).click();
  await expect(page.getByText("send_email has changed")).toBeHidden();
});

test("a rule change shows which past calls it affects, and the log stays intact", async ({ page }) => {
  await page.getByRole("button", { name: "Refund 12", exact: true }).click();
  await expect(heard(page)).toContainText("Paid 12 back to Meera Iyer.");
  await page.getByRole("link", { name: "Rules" }).click();
  await page
    .getByRole("article", { name: "Small refunds" })
    .getByRole("textbox", { name: "Value" })
    .fill("10");
  await expect(page.getByRole("heading", { name: "1 of 1 past calls would go differently" })).toBeVisible();
  await shoot(page, "rules");
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(page.getByRole("button", { name: "Save rules" })).toBeHidden();
  await page.getByRole("link", { name: "Log" }).click();
  await expect(page.getByText("All 4 entries are intact")).toBeVisible();
  await shoot(page, "log");
});

test("the pages fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Refund 420" }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  await shoot(page, "phone");
  for (const path of ["/", "/calls", "/rules", "/tools", "/log"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(extra, path).toBeLessThanOrEqual(0);
  }
});
