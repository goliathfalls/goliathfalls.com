import { expect, type Page, test } from "@playwright/test";
import { TOWNS } from "../playwright.config";

interface Hunt {
  world: { reserves: number };
  view: { town: { shown: Map<string, string> } };
  skip(seconds: number): void;
}
const online = `http://localhost:${TOWNS}`;
const slow = { timeout: 60_000 };

let errors: string[] = [];
const watch = (page: Page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
};
test.beforeEach(({ page }) => {
  errors = [];
  watch(page);
});
test.afterEach(() =>
  expect(errors.filter((e) => !e.includes("Error creating WebGL context"))).toEqual([]),
);

/** The town page works without 3D. Drawing it in software takes most of a slow check machine. */
const without3D = (page: Page) =>
  page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });

const play = (page: Page, seconds: number) =>
  page.evaluate((s) => (window as unknown as { hunt: Hunt }).hunt.skip(s), seconds);

async function join(page: Page, name: string, done = "Join the company") {
  await expect(page).toHaveURL(/hunter\.html/, slow);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Moss").check();
  await page.getByRole("button", { name: done }).click();
  await expect(page).toHaveURL(/index\.html/, slow);
}
/** Empty until the page has started the hunt. */
const drawn = (page: Page, id: string) =>
  page.evaluate(
    (id) => (window as unknown as { hunt?: Hunt }).hunt?.view.town.shown.get(id) ?? "",
    id,
  );
const bronze = (page: Page) => page.locator("#goods dd").nth(2).locator("span");

test("first hunt, name, town, hunt, reward and a stronger town", { tag: "@journey" }, async ({
  page,
}) => {
  // A first visit is in the hunt at once, without a name and without a menu.
  await page.goto("/");
  await page.waitForFunction(() => "hunt" in window);
  await expect(page.locator("#menu")).toBeHidden(slow);
  await expect(page).not.toHaveURL(/hunter/);
  await play(page, 1500);
  await expect(page.locator("#spoils")).toContainText("bronze", slow);
  await page.getByRole("button", { name: "Click to meet the village" }).click(slow);
  // No form stands in the way. The village says what comes next: the giant still lies on the shore.
  await expect(page.locator("#title")).toHaveText("Your town", slow);
  await expect(page.locator("#way-text")).toContainText("Go into its body once", slow);
  await page.getByRole("link", { name: "Go to the shore" }).click();
  await expect(page.getByRole("button", { name: "Click to go to the shore" })).toBeVisible(slow);
  // A name is there for whoever wants one.
  await page.getByRole("link", { name: "Hunter", exact: true }).click();
  await join(page, "Ren", "Save and go back");
  // The rest begins before the second hunt, in a town without any goods from the first.
  await page.evaluate(() => {
    const town = JSON.parse(localStorage.getItem("town")!);
    Object.assign(town, { hunts: 1, taken: 0 });
    Object.assign(town.round, { phase: "hunt" });
    Object.assign(town.goods, { timber: 120, stone: 90, bronze: 0 });
    localStorage.setItem("town", JSON.stringify(town));
  });
  // After a lost hunt, the building that helps most stands beside the words that ask for it.
  await page.evaluate(() => {
    const before = localStorage.getItem("town")!;
    const town = JSON.parse(before);
    Object.assign(town, { hunts: 1 });
    Object.assign(town.goods, { bronze: 60 });
    localStorage.setItem("town", JSON.stringify(town));
    sessionStorage.setItem("before", before);
  });
  await page.goto("/town.html");
  await page.getByRole("button", { name: "Build the longhouse" }).click(slow);
  await expect(page.locator("#queue li")).toHaveCount(1);
  await expect(page.locator("#way-text")).toContainText("Bring it down");
  await expect(page.locator("#next")).toBeHidden();
  await page.evaluate(() => localStorage.setItem("town", sessionStorage.getItem("before")!));
  await page.goto("/");
  await page.getByRole("link", { name: "Town", exact: true }).click();
  await expect(page.locator("#title")).toHaveText("Ren's town", slow);
  await expect(page.getByRole("button", { name: /^Forge/ })).toBeDisabled();
  await page.getByRole("button", { name: "Sawmill: Build" }).click();
  await expect(page.locator("#queue li")).toHaveCount(1);

  // The hunt shows the builders at work, and then the finished sawmill.
  await page.getByRole("link", { name: "Go to the hunt" }).click();
  await expect.poll(() => drawn(page, "sawmill"), slow).toBe("1 false");
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(1500));
  await expect(page.locator("#spoils")).toContainText("bronze", slow);
  await expect(page.locator("#spoils")).toContainText("+400 stone");
  // The giant lies on the shore now. What comes out of its body goes to the town as well.
  await page.getByRole("button", { name: "Click to walk out" }).click(slow);
  await expect(page.locator("#spoils")).toBeHidden();
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(900));
  await expect(page.locator("#spoils")).toContainText("lamp oil", slow);
  await page.getByRole("link", { name: "Town", exact: true }).click();
  // Nobody can bring home hide yet, so the town does not speak of it.
  await expect(page.locator("#goods dt:visible")).toHaveText(
    ["Timber", "Stone", "Bronze", "Lamp oil"],
    slow,
  );
  await expect
    .poll(async () => Number(await bronze(page).textContent()), slow)
    .toBeGreaterThan(200);

  // Reloading must not pay again, and the town survives it.
  const had = await bronze(page).textContent();
  await page.reload();
  await expect(bronze(page)).toHaveText(had!, slow);
});

test("what you build on a phone appears in the hunt on the computer", async ({
  page,
  browser,
  request,
}) => {
  // Other tests click through joining. Here the town is made directly, which saves three 3D pages.
  const { key } = await (await request.post(`${online}/api/new`)).json();
  const joined = await request.post(`${online}/api/hunter`, {
    headers: { authorization: `Bearer ${key}` },
    data: { name: "Ren", dye: "moss" },
  });
  expect(joined.ok()).toBe(true);
  await page.addInitScript((key) => localStorage.setItem("town-key", key), key);
  await page.goto(`${online}/index.html`);
  await page.getByRole("button", { name: "Click to hunt" }).click();
  // Two pages and the town server share one slow check machine here. One picture a second from the
  // hunt is enough to see the town change.
  await page.evaluate(() => {
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => window.setTimeout(() => next(draw), 1000);
  });

  const phone = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  watch(phone);
  await without3D(phone);
  await phone.goto(`${online}/town.html#town=${key}`);
  await expect(phone.locator("#title")).toHaveText("Ren's town", slow);
  expect(phone.url()).not.toContain(key);
  await phone.getByRole("button", { name: "Quarry: Build" }).click();
  await expect.poll(() => drawn(page, "quarry"), slow).toBe("1 false");
  await expect(phone.locator("#towns")).toContainText("Ren", slow);
  await phone.context().close();
});

test("the list of towns outlives a server that does not answer", async ({ page }) => {
  await page.goto(`${online}/hunter.html`);
  await join(page, "Ren");
  const mira = { id: 1, name: "Mira", levels: { sawmill: 2 }, hunts: 1, taken: 1, spared: 0 };
  let asked = 0;
  let quiet = true;
  await page.route("**/api/shore", (route) => {
    asked++;
    // An empty answer that is no JSON. A cut connection would be an error in the console.
    return route.fulfill(quiet ? { body: "" } : { json: { towns: [mira] } });
  });
  await without3D(page);
  await page.clock.install();
  await page.goto(`${online}/town.html`);
  await expect.poll(() => asked, slow).toBe(1);
  quiet = false;
  const later = (seconds: number, times: number) =>
    expect
      .poll(async () => {
        await page.clock.fastForward(seconds * 1000);
        return asked;
      }, slow)
      .toBeGreaterThanOrEqual(times);
  await later(4, 2);
  await expect(page.locator("#towns")).toContainText("Mira", slow);
  quiet = true;
  // Two more questions without an answer: the second one is only asked after the first has failed.
  await later(20, asked + 2);
  await expect(page.locator("#towns")).toContainText("Mira");
});

test("a link from someone else does not take your town away", async ({ page }) => {
  await page.goto(`${online}/hunter.html`);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("town-key")), slow).toBeTruthy();
  const key = await page.evaluate(() => localStorage.getItem("town-key"));
  page.once("dialog", (d) => d.dismiss());
  await page.goto(`${online}/town.html#town=someone-else`);
  await expect(page.locator("#title")).toBeVisible(slow);
  expect(await page.evaluate(() => localStorage.getItem("town-key"))).toBe(key);
});

test("the town works when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.goto("/hunter.html");
  await join(page, "Zoë");
  // The tab's name carries all of the town, also what an older version would not know.
  await page.evaluate(() => {
    const kept = JSON.parse(window.name.slice("hunt-save:".length));
    const town = JSON.parse(kept.town);
    Object.assign(town.goods, { hide: 12, oil: 450 });
    Object.assign(town, { fallen: { hushbill: 1, "giant-of-later": 2 }, spared: 3 });
    window.name = `hunt-save:${JSON.stringify({ ...kept, town: JSON.stringify(town) })}`;
  });
  await page.getByRole("link", { name: "Town", exact: true }).click();
  await expect(page.locator("#title")).toHaveText("Zoë's town", slow);
  await expect(page.locator("#goods dt")).toHaveText(
    ["Timber", "Stone", "Bronze", "Hide", "Lamp oil"],
    slow,
  );
  await expect(page.locator("#goods dd").nth(4)).toContainText("450");
  await page.getByRole("button", { name: "Sawmill: Build" }).click();
  await expect(page.locator("#queue li")).toHaveCount(1);
  const kept = await page.evaluate(() => JSON.parse(window.name.slice("hunt-save:".length)).town);
  expect(JSON.parse(kept).fallen).toEqual({ hushbill: 1, "giant-of-later": 2 });
});

test("a full goal opens the portal, and it leads to the next map", async ({ page }) => {
  await page.goto("/hunter.html");
  await join(page, "Ren");
  // A town whose giant is down, and that has all the goods it needs.
  await page.evaluate(() => {
    const town = JSON.parse(localStorage.getItem("town")!);
    town.goods = { timber: 900, stone: 900, bronze: 900 };
    town.round.phase = "gather";
    Object.assign(town, { hunts: 1, taken: 1 });
    localStorage.setItem("town", JSON.stringify(town));
  });
  await page.getByRole("link", { name: "Town", exact: true }).click();
  await expect(page.getByRole("button", { name: "Give what you have" })).toBeEnabled(slow);
  await page.getByRole("link", { name: "Go to the shore" }).click();
  // The goods can also be given from the hunt, without a visit to the town.
  await page.getByRole("button", { name: "Give to the portal" }).click(slow);
  await expect(page.locator("#lead")).toHaveText("The portal is open.", slow);
  await page.getByRole("button", { name: "Click to go to the shore" }).click(slow);
  await expect(page.locator("#goal")).toContainText("The portal to the next land is open", slow);
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(60));
  await page.getByRole("button", { name: "Click to step out" }).click(slow);
  await expect(page.getByRole("button", { name: "Click to hunt" })).toBeVisible(slow);
  await page.getByRole("link", { name: "Town", exact: true }).click();
  await expect(page.locator("#way-title")).toHaveText("Map 2", slow);
});

test("the last portal ends the game, and the town can begin again", async ({ page }) => {
  await page.goto("/hunter.html");
  await join(page, "Ren");
  await page.evaluate(() => {
    const town = JSON.parse(localStorage.getItem("town")!);
    town.levels.forge = 1;
    Object.assign(town.round, { map: 2, phase: "portal", spared: true, friends: [0] });
    Object.assign(town, { hunts: 3, taken: 1, spared: 2 });
    localStorage.setItem("town", JSON.stringify(town));
  });
  await page.reload();
  await page.getByRole("button", { name: "Click to go to the shore" }).click(slow);
  await expect(page.locator("#goal")).toContainText("The portal is open. Walk through it", slow);
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(90));
  await expect(page.locator("#title")).toHaveText("Every land is free", slow);
  await expect(page.locator("#lead")).toContainText("You spared Breakpalm and Hushbill");
  await page.getByRole("button", { name: "Click to go home" }).click(slow);
  await page.getByRole("button", { name: "Click to begin again" }).click(slow);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("town")!));
  await expect.poll(async () => (await saved()).round.map, slow).toBe(0);
  expect((await saved()).levels.forge).toBe(1);
});

test("a better hook bought on the hunter page is in your hands in the hunt", async ({ page }) => {
  await page.goto("/hunter.html");
  // Someone new only chooses a name and a coat.
  await expect(page.locator("#gear")).toBeHidden();
  await join(page, "Ren");
  await page.evaluate(() => {
    const town = JSON.parse(localStorage.getItem("town")!);
    town.goods = { timber: 100, stone: 100, bronze: 100 };
    town.levels.forge = 1;
    localStorage.setItem("town", JSON.stringify(town));
  });
  await page.getByRole("link", { name: "Hunter", exact: true }).click();
  await expect(page.locator("#weapons")).toContainText("Stripping knives", slow);
  await page.getByRole("button", { name: "Reel: Improve" }).click();
  await expect(page.locator("#purse")).toContainText("70 bronze", slow);
  await page.getByRole("button", { name: "Save and go back" }).click();
  await expect(page).toHaveURL(/index\.html/, slow);
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { hunt?: { me: { rig: { range: number } } } }).hunt?.me.rig.range,
        ),
      slow,
    )
    .toBe(75);
});
