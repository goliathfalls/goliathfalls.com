import { expect, type Page, test } from "@playwright/test";
import { TOWNS } from "../playwright.config";
import {
  CARDS,
  EDGES,
  KILLERS,
  MOVES,
  type Report,
  STEPS,
  type StepName,
  VERSION,
  WEAPONS,
} from "../src/numbers/format";

interface Hunt {
  world: { outcome: string; time: number; giant: { plates: { broken: boolean }[] } };
  hall: { time: number } | null;
  skip(seconds: number): void;
  draw(ms: number): void;
}
const online = `http://localhost:${TOWNS}`;
const slow = { timeout: 60_000 };
const ABOUT =
  "We count how you play, how well it runs, your kind of device and the site you came from. It stays on our own server without your name or address, only with a code made from your town. After 90 days only daily totals stay.";

const stepsOf = (r: Report) => STEPS.filter((_, i) => r.steps & (1 << i));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const fought = (r: Report) => sum(r.hunts.map((h) => h.outside + h.within));
const LEEWAY_OF_THE_SERVER = 60;
const toggle = (page: Page) => page.getByRole("switch", { name: "Count my visits" });
const skip = (page: Page, seconds: number) =>
  page.evaluate((s) => (window as unknown as { hunt: Hunt }).hunt.skip(s), seconds);
const draw = (page: Page, count: number, ms: number) =>
  page.evaluate(
    ([count, ms]) => {
      for (let i = 0; i < count; i++) (window as unknown as { hunt: Hunt }).hunt.draw(ms);
    },
    [count, ms],
  );
/** What the browser does when the page goes away. */
const leave = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
const kept = (page: Page) => page.evaluate(() => Object.values({ ...sessionStorage }).join(""));
const ready = (page: Page) =>
  expect.poll(() => page.evaluate(() => localStorage.getItem("town")), slow).toBeTruthy();

/** The switch stands behind one small word. */
const open = (page: Page) => page.locator("#numbers summary").click(slow);
/** After a click or a redirect. A slow computer starts the new page's program late. */
async function arrive(page: Page, at: RegExp) {
  await expect(page).toHaveURL(at, slow);
  await page.waitForLoadState();
}

/** Stands in for the part of the server that takes reports. */
async function listen(page: Page) {
  const got: { report: Report; key: string | undefined }[] = [];
  await page.route("**/api/numbers", (route) => {
    const request = route.request();
    got.push({ report: request.postDataJSON(), key: request.headers().authorization });
    return route.fulfill({ status: 204 });
  });
  return got;
}
/** Leaves until a report with this step has come. The first may be tried before the town is there. */
async function reportWith(page: Page, got: { report: Report }[], step: StepName) {
  await expect
    .poll(async () => {
      await leave(page);
      return got.some(({ report }) => stepsOf(report).includes(step));
    }, slow)
    .toBe(true);
  return got.findLast(({ report }) => stepsOf(report).includes(step))!.report;
}

test("a hunt played by the computer is reported, and the visit goes on over pages", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const got = await listen(page);
  await page.goto(`${online}/?bot&manual&seed=1&picture=light&from=check&utm_medium=x&fbclid=y`, {
    referer: "https://www.example.org/some/page",
  });
  expect(new URL(page.url()).search).toBe("?bot&manual&seed=1&picture=light");
  await ready(page);
  await draw(page, 3, 1000);
  await draw(page, 20, 16);
  await skip(page, 900);
  const played = await page.evaluate(() => {
    const { world, hall } = (window as unknown as { hunt: Hunt }).hunt;
    return {
      outcome: world.outcome,
      outside: Math.round(world.time),
      within: Math.round(hall!.time),
      plates: world.giant.plates.filter((p) => p.broken).length,
    };
  });
  expect(played.outcome).toBe("won");

  // The end of a hunt is sent without being asked for.
  await expect.poll(() => got.length, slow).toBeGreaterThan(0);
  const { report, key } = got[0];
  expect(key).toBe(`Bearer ${await page.evaluate(() => localStorage.getItem("town-key"))}`);
  expect(report).toMatchObject({
    format: 1,
    player: "computer",
    device: "desktop",
    site: "example.org",
    tag: "check",
    screen: 0,
    errors: [],
  });
  expect(report.version).toMatch(VERSION);
  expect(CARDS).toContain(report.card);
  expect(Number.isInteger(report.pixels)).toBe(true);
  expect(stepsOf(report)).toEqual(
    expect.arrayContaining(["opened", "hunt", "cut", "plate", "open", "inside", "heart", "fell"]),
  );
  expect(stepsOf(report)).not.toContain("out");
  expect(report.hunts).toHaveLength(1);
  const [hunt] = report.hunts;
  expect(hunt).toMatchObject({
    n: 0,
    map: 0,
    ending: "take",
    outside: played.outside,
    within: played.within,
    plates: played.plates,
  });
  const skippedSecondsInTheFirstReport = fought(report);
  expect(skippedSecondsInTheFirstReport).toBe(played.outside + played.within);
  expect(WEAPONS as readonly string[]).toContain(hunt.weapon);
  expect(hunt.moves).toHaveLength(MOVES.length);
  expect(sum(hunt.moves)).toBeGreaterThan(0);
  expect(hunt.deaths).toHaveLength(KILLERS.length);
  expect(report.places).toHaveLength(1);
  const [shore] = report.places;
  expect(shore).toMatchObject({ place: "shore", map: 0, longestGap: 1000 });
  expect(shore.gaps).toHaveLength(EDGES.length + 1);
  expect(shore.gaps[EDGES.indexOf(16.8)]).toBe(20);
  expect(sum(shore.gaps)).toBe(shore.pictures);
  expect(sum(shore.works)).toBe(shore.pictures);

  await page.getByRole("button", { name: "Click to walk out" }).click(slow);
  await skip(page, 1);
  await draw(page, 5, 16);
  // What has arrived is not sent again, so a later report with this step may hold no places.
  const outside = () => got.map((g) => g.report).filter((r) => stepsOf(r).includes("out"));
  await expect
    .poll(async () => {
      await leave(page);
      return [...new Set(outside().flatMap((r) => r.places.map((p) => p.place)))];
    }, slow)
    .toEqual(["calm"]);
  expect(outside().flatMap((r) => r.hunts)).toHaveLength(0);

  await page.goto(`${online}/?bot&manual&inside&seed=2&picture=light`);
  await skip(page, 2);
  await expect
    .poll(async () => {
      await leave(page);
      return got.some((g) => g.report.hunts.some((h) => h.n === 1));
    }, slow)
    .toBe(true);
  const again = got.at(-1)!.report;
  expect(again).toMatchObject({ visit: report.visit, site: "example.org", tag: "check" });
  expect(stepsOf(again)).toContain("again");

  await page.goto(`${online}/town.html`);
  const town = await reportWith(page, got, "town");
  expect(town.visit).toBe(report.visit);
  const growthAfterTheFirstReport = Math.max(...got.slice(1).map((g) => fought(g.report)));
  expect(growthAfterTheFirstReport).toBeLessThan(LEEWAY_OF_THE_SERVER);
  expect(await page.evaluate(() => document.cookie)).toBe("");
  expect(errors).toEqual([]);
});

test("the switch stops and starts the counting at once, and is remembered", async ({ page }) => {
  const got = await listen(page);
  await page.goto(`${online}/?manual&seed=1&picture=light`);
  await ready(page);
  await expect(page.getByText("Privacy", { exact: true })).toBeVisible();
  await expect(page.getByText(ABOUT, { exact: true })).not.toBeVisible();
  await open(page);
  await expect(page.getByText(ABOUT, { exact: true })).toBeVisible();
  const control = toggle(page);
  await expect(control).toBeChecked();
  await expect(page.locator("#numbers")).toContainText("On");
  const first = await reportWith(page, got, "opened");

  await control.click();
  await expect(control).not.toBeChecked();
  await expect(page.locator("#numbers")).toContainText("Off");
  expect(await kept(page)).toBe("");
  const sent = got.length;
  await leave(page);

  await page.reload();
  await open(page);
  await expect(control).not.toBeChecked();
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await skip(page, 900);
  await page.waitForTimeout(2500);
  await leave(page);
  expect(got).toHaveLength(sent);
  expect(await kept(page)).toBe("");

  await page.goto(`${online}/?manual&seed=1&picture=light`);
  await page.locator("#numbers summary").focus();
  await page.keyboard.press("Enter");
  await control.focus();
  await page.keyboard.press("Space");
  await expect(control).toBeChecked();
  await expect
    .poll(async () => {
      await leave(page);
      return got.length;
    }, slow)
    .toBeGreaterThan(sent);
  const second = got.at(-1)!.report;
  expect(second.visit).not.toBe(first.visit);
  expect(second.hunts).toHaveLength(0);
});

test("a thumb works the switch too", async ({ browser }) => {
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await phone.newPage();
  const got = await listen(page);
  await page.goto(`${online}/?manual&seed=1&picture=light`);
  expect((await reportWith(page, got, "opened")).device).toBe("touch");
  await page.getByText("Privacy", { exact: true }).tap();
  const box = (await page.locator("#numbers label").boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(40);
  await page.getByText("Count my visits").tap();
  await expect(toggle(page)).not.toBeChecked();
  await toggle(page).tap();
  await expect(toggle(page)).toBeChecked();
  await phone.close();
});

for (const [name, value] of [
  ["doNotTrack", "1"],
  ["globalPrivacyControl", true],
] as const)
  test(`${name} stops all counting`, async ({ page }) => {
    const got = await listen(page);
    await page.addInitScript(
      ([name, value]) => Object.defineProperty(Navigator.prototype, name, { get: () => value }),
      [name, value] as const,
    );
    await page.goto(`${online}/?manual&seed=1&picture=light&inside`);
    await ready(page);
    await open(page);
    await expect(toggle(page)).toBeDisabled();
    await expect(toggle(page)).not.toBeChecked();
    await expect(
      page.getByText("Your browser asks not to be counted, so you are not."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Click to hunt" }).click();
    await skip(page, 900);
    await page.waitForTimeout(2500);
    await leave(page);
    expect(got).toHaveLength(0);
    expect(await kept(page)).toBe("");
  });

test("without a server nothing is sent and there is no switch", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("/api/")) asked.push(r.url());
  });
  await page.goto("/?manual&seed=1&picture=light&inside");
  await expect(page.getByRole("button", { name: "Click to hunt" })).toBeVisible();
  await expect(toggle(page)).toHaveCount(0);
  await expect(page.locator("#numbers")).toHaveCount(0);
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await skip(page, 900);
  await page.waitForTimeout(2500);
  await leave(page);
  expect(await kept(page)).toBe("");
  await page.goto("/town.html");
  await leave(page);
  expect(asked).toEqual([]);
});

/** Only where the pages lead and what they hold matters in these, so little is drawn. */
const drawSeldom = (page: Page) =>
  page.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => window.setTimeout(() => next(draw), 200);
  });

/** The first hunt begins without a click. Here it is played to its end at once. */
async function firstHunt(page: Page) {
  await expect(page.locator("#hud")).toBeVisible(slow);
  await expect(page.locator("#menu")).toBeHidden();
  await skip(page, 1500);
  await expect(page.getByRole("button", { name: "Click to meet the village" })).toBeVisible(slow);
}

test("a first visitor who comes by a marked link still begins in the hunt", async ({ page }) => {
  await drawSeldom(page);
  // One mark we know and one we do not, with and without a server.
  for (const marks of ["utm_source=news&fbclid=1", "something=else"]) {
    await page.goto(`/?${marks}`);
    await expect(page.locator("#hud")).toBeVisible(slow);
    await expect(page.locator("#menu")).toBeHidden();
    await page.evaluate(() => localStorage.clear());
  }
  const got = await listen(page);
  await page.goto(`${online}/?from=trailer&something=else`);
  await firstHunt(page);
  expect((await reportWith(page, got, "opened")).tag).toBe("trailer");
});

test("a first visitor who could read the switch while the game loaded counts during the first hunt", async ({
  page,
}) => {
  await drawSeldom(page);
  const got = await listen(page);
  await page.goto(`${online}/`);
  await expect(page.locator("#hud")).toBeVisible(slow);
  await ready(page);
  const seen = () => page.evaluate(() => localStorage.getItem("numbers-seen"));
  // The menu stands there while the game loads, and goes away by itself.
  await page.evaluate(() => {
    document.getElementById("menu")!.hidden = false;
  });
  await expect.poll(seen, slow).toBe("yes");
  await page.evaluate(() => {
    document.getElementById("menu")!.hidden = true;
  });
  await reportWith(page, got, "opened");
  await expect(page.locator("#menu")).toBeHidden();
});

test("a first visitor sees the switch before anything is sent, and one choice holds everywhere", async ({
  page,
}) => {
  await drawSeldom(page);
  const got = await listen(page);
  // Remembers from which page each report left, also while that page goes away, and whether the word
  // had been in sight long enough by then, such as while the game loaded.
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    const noting = (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith("/api/numbers")) {
        const from = localStorage.getItem("sent-from") ?? "";
        const wasSeen = localStorage.getItem("numbers-seen");
        localStorage.setItem(
          "sent-from",
          `${from} ${wasSeen ? "" : "unseen:"}${location.pathname}`,
        );
      }
      return send(url, init);
    };
    Object.assign(window, { fetch: noting });
  });
  const sentFrom = () => page.evaluate(() => localStorage.getItem("sent-from") ?? "");
  await page.goto(`${online}/`);
  const word = page.getByText("Privacy", { exact: true });
  await expect(page.locator("#hud")).toBeVisible(slow);
  await ready(page);
  await expect(word).toBeHidden();
  await leave(page);
  expect(await sentFrom()).not.toContain("unseen:");
  await firstHunt(page);
  await expect(word).toBeInViewport();
  await reportWith(page, got, "opened");
  expect(await sentFrom()).toMatch(/^( \/)+$/);

  await open(page);
  await expect(page.getByText(ABOUT, { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(toggle(page)).toBeChecked();
  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  const sent = await sentFrom();
  await page.getByRole("button", { name: "Click to meet the village" }).click();
  await arrive(page, /town\.html/);
  // They saw it on the first screen, after the hunt.
  await expect(page.locator("#numbers")).toHaveCount(0);
  // The server does not count a hunt that took seconds. Without a name the next one would begin at
  // once, as for somebody who was never here.
  await page.goto(`${online}/hunter.html`);
  await expect(page.locator("#numbers")).toHaveCount(0);
  await page.getByLabel("Name").fill("Ren");
  await page.getByRole("button", { name: "Join the company" }).click();
  await arrive(page, /index\.html/);
  await open(page);
  await expect(toggle(page)).not.toBeChecked();
  const seen = () => page.evaluate(() => localStorage.getItem("numbers-seen"));
  await expect.poll(seen, slow).toBe("yes");
  await leave(page);

  await page.getByRole("link", { name: "Town", exact: true }).click();
  await arrive(page, /town\.html/);
  await expect(page.locator("#title")).toHaveText("Ren's town", slow);
  await expect(page.locator("#numbers")).toHaveCount(0);
  await leave(page);
  expect(await sentFrom()).toBe(sent);

  await page.getByRole("link", { name: "Go to the hunt" }).click();
  await arrive(page, /index\.html/);
  await open(page);
  await expect(toggle(page)).not.toBeChecked();
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  // A visitor who is known stays on the first page, and it reports.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await ready(page);
  await expect
    .poll(async () => {
      await leave(page);
      return sentFrom();
    }, slow)
    .toMatch(/index\.html$/);
});

for (const [width, height] of [
  [1280, 720],
  [844, 390],
  [390, 844],
])
  for (const path of ["hunter.html", "town.html"])
    test(`who begins on ${path} finds the word at ${width} by ${height}`, async ({ page }) => {
      await drawSeldom(page);
      await page.setViewportSize({ width, height });
      const got = await listen(page);
      await page.goto(`${online}/${path}`);
      await expect(page.getByText("Privacy", { exact: true })).toBeInViewport({ ratio: 1 });
      await open(page);
      await expect(page.getByText(ABOUT, { exact: true })).toBeInViewport({ ratio: 1 });
      await toggle(page).click();
      await expect(toggle(page)).not.toBeChecked();
      const sent = got.length;
      await ready(page);
      await page.waitForTimeout(1500);
      await leave(page);
      expect(got).toHaveLength(sent);
    });

test("when the server has closed a visit, a new one begins", async ({ page }) => {
  await drawSeldom(page);
  const visits: number[] = [];
  await page.route("**/api/numbers", (route) => {
    visits.push(route.request().postDataJSON().visit);
    return route.fulfill({ status: visits.length === 1 ? 410 : 204 });
  });
  await page.goto(`${online}/town.html`);
  await expect
    .poll(async () => {
      await leave(page);
      return visits.length;
    }, slow)
    .toBeGreaterThan(1);
  expect(visits[1]).not.toBe(visits[0]);
});

test("a saved hunt opens in a fresh browser, stays there and is not counted", async ({ page }) => {
  const got = await listen(page);
  await page.goto(`${online}/?replay`);
  await expect(page.locator("#title")).toHaveText("Watch a saved hunt");
  // The town answers late. Nobody may be sent on to the hunter's page then.
  await ready(page);
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).search).toBe("?replay");
  await expect(page.locator("#title")).toHaveText("Watch a saved hunt");
  await expect(toggle(page)).toHaveCount(0);
  await leave(page);
  expect(got).toHaveLength(0);
});
