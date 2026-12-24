import { expect, test } from "@playwright/test";

test("two guests compete, change dates, decline, retry and print a booking", async ({
  page,
  browser,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto("/");
  await expect(page.locator(".row button")).toHaveCount(140);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "test-results/desktop.png", fullPage: true });
  const second = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await second.goto("/");
  await expect(second.locator("#seat-A7")).toBeEnabled();
  expect(await second.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await second.screenshot({ path: "test-results/mobile.png", fullPage: true });
  const third = await browser.newPage({ baseURL });
  await third.goto("/");
  await expect(third.locator("#waiting")).toBeVisible();
  await page.locator("#seat-A7").click();
  await expect(page.locator("#count")).toHaveText("1");
  await expect(second.locator("#seat-A7")).toBeDisabled({ timeout: 8000 });
  await second.locator("#date").tap();
  await second.locator("dialog .option").nth(1).tap();
  await expect(second).toHaveURL(/#2$/);
  await expect(third.locator("#waiting")).toBeHidden({ timeout: 8000 });
  await second.locator("#seat-A7").tap();
  await expect(second.locator("#count")).toHaveText("1");
  await page.locator("#seat-A8").click();
  await expect(page.locator("#total")).toHaveText("$300.00");
  await page.screenshot({ path: "test-results/selected.png", fullPage: true });
  await page.locator("#checkout").click();
  await page.getByText("Simulate a decline").click();
  await expect(page.locator("#problem")).toContainText("declined");
  await page.getByText("Pay $300.00").click();
  await expect(page.locator("#heading")).toHaveText("Booking confirmed");
  await expect(page.locator("article")).toContainText("A7, A8");
  await expect(page.locator("#count")).toHaveText("0");
  await page.reload();
  await expect(page.locator("#seat-A7")).toBeDisabled();
  await page.locator("#tickets").click();
  await expect(page.locator("article")).toHaveCount(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("article")).toBeVisible();
  expect(errors).toEqual([]);
  await second.close();
  await third.close();
});
