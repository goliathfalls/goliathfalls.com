import { expect, type Page, test } from "@playwright/test";

interface Hunt {
  world: {
    time: number;
    opening: { phase: string; isSteered: boolean; built: number; logs: { held: number } } | null;
  };
  me: { pos: { x: number; z: number } };
  view: { isAway: boolean };
}
const hunt = (page: Page) =>
  page.evaluate(() => {
    const { world, view } = (window as unknown as { hunt: Hunt }).hunt;
    const { opening } = world;
    return { time: world.time, phase: opening?.phase, mine: opening?.isSteered, away: view.isAway };
  });
/**
 * When the first key took over the hunter and when the view was back behind them, in seconds of the
 * hunt. A machine that draws two pictures a second needs much longer for it on the clock. It looks
 * after each picture, and gives up at second 5, before the lens comes down by itself.
 */
const viewBack = (page: Page) =>
  page.evaluate(async () => {
    const { world, view } = (window as unknown as { hunt: Hunt }).hunt;
    const at: { key?: number; back?: number } = {};
    while (at.back === undefined && world.time < 5) {
      await new Promise(requestAnimationFrame);
      if (world.opening?.isSteered) at.key ??= world.time;
      if (!view.isAway) at.back = world.time;
    }
    return at;
  });
/** The game is there and has got ready. */
const ready = (page: Page) =>
  page.waitForFunction(() => "hunt" in window && !document.getElementById("loading"), undefined, {
    timeout: 60_000,
  });

test("a first visit opens with the view from the quay, and one key ends it", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await expect(page.locator("#menu")).toBeHidden();
  await expect(page.locator("body")).toHaveClass(/opening/);
  await expect(page.locator("#hint")).toBeHidden();
  expect(await hunt(page)).toMatchObject({ phase: "run", away: true });
  const flight = viewBack(page);
  await page.keyboard.down("KeyD");
  const { key, back } = await flight;
  await page.keyboard.up("KeyD");
  expect(key).toBeDefined();
  // The flight takes 0.7 seconds, and a slow machine draws only every tenth of a second of the hunt.
  expect(back).toBeDefined();
  expect(back! - key!).toBeLessThan(1.2);
  await expect(page.locator("body")).not.toHaveClass(/opening/);
});

test("who has hunted before begins with the menu and can play the opening again", async ({
  page,
}) => {
  await page.goto("/hunter.html");
  await page.getByLabel("Name").fill("Rowan");
  await page.getByRole("button", { name: "Join the company" }).click();
  await expect(page).toHaveURL(/index\.html/);
  await ready(page);
  await expect(page.locator("#play")).toBeVisible();
  expect((await hunt(page)).phase).toBeUndefined();
  await page.getByText("Controls", { exact: true }).click();
  await page.getByRole("button", { name: "Play the opening" }).click();
  await expect(page.locator("#menu")).toBeHidden();
  await expect.poll(async () => (await hunt(page)).phase).toBe("run");
});

test("links with a tool leave the opening out", async ({ page }) => {
  await page.goto("/?seed=3");
  await ready(page);
  expect((await hunt(page)).phase).toBeUndefined();
});

test("Enter skips to the finished camp with its wood", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const skip = page.getByRole("button", { name: "Skip" });
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(skip).toBeHidden();
  await expect.poll(async () => (await hunt(page)).phase).toBe("plate");
  const { built, held } = await page.evaluate(() => {
    const { opening } = (window as unknown as { hunt: Hunt }).hunt.world;
    return { built: opening?.built, held: opening?.logs.held };
  });
  expect(built).toBe(1);
  expect(held).toBeGreaterThanOrEqual(5);
  await expect(page.locator("#hud")).toBeVisible();
});

test("who has hunted before sets out from the camp", async ({ page }) => {
  await page.goto("/hunter.html");
  await page.getByLabel("Name").fill("Rowan");
  await page.getByRole("button", { name: "Join the company" }).click();
  await ready(page);
  await page.locator("#play").click();
  const { x, z, phase } = await page.evaluate(() => {
    const { world, me } = (window as unknown as { hunt: Hunt }).hunt;
    return { x: me.pos.x, z: me.pos.z, phase: world.opening?.phase };
  });
  expect(phase).toBeUndefined();
  expect(Math.abs(x + 3.5)).toBeLessThan(3);
  expect(Math.abs(z + 456)).toBeLessThan(5);
  await expect(page.locator("#skip")).toBeHidden();
});
