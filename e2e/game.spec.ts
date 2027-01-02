import { expect, type Page, type TestInfo, test } from "@playwright/test";

interface Hunt {
  world: {
    outcome: string;
    time: number;
    giant: {
      torso: { pos: { x: number; y: number; z: number } };
      plates: { broken: boolean; box: { pos: { x: number; y: number; z: number } } }[];
    };
  };
  hall: { outcome: string; carried?: { stone: number } } | null;
  spoils: { stone: number; oil: number };
  me: { pos: { x: number; z: number }; state: string; reel: number };
  controls: { yaw: number; pitch: number; active: boolean };
  view: {
    camera: { position: { x: number; y: number; z: number } };
    quality: { shadows: boolean };
    renderer: { info: { render: { triangles: number } } };
  };
  skip(seconds: number): void;
  draw(ms: number): void;
  hold(still: boolean): void;
}
const state = (page: Page) =>
  page.evaluate(() => {
    const { world, me } = (window as unknown as { hunt: Hunt }).hunt;
    return { outcome: world.outcome, time: world.time, x: me.pos.x, z: me.pos.z, state: me.state };
  });

/** The browser says this when the computer has no sound device. The game plays on in silence. */
const NO_SPEAKERS =
  "The AudioContext encountered an error from the audio device or the WebAudio renderer.";
/** Without a graphics card a screenshot waits behind every queued frame, so hold the game still. */
async function picture(page: Page, info: TestInfo, name: string) {
  const hold = (still: boolean) =>
    page.evaluate((s) => (window as unknown as { hunt: Hunt }).hunt.hold(s), still);
  await hold(true);
  await info.attach(name, { body: await page.screenshot(), contentType: "image/png" });
  await hold(false);
}

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on(
    "console",
    (m) => m.type() === "error" && m.text() !== NO_SPEAKERS && errors.push(m.text()),
  );
});
test.afterEach(() => expect(errors).toEqual([]));

test("the game opens, starts and obeys the keyboard", { tag: "@quick" }, async ({ page }) => {
  await page.goto("/?seed=1");
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await expect(page.locator("#goal")).toHaveText("Cut both plates off one leg");
  const before = await state(page);
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => (await state(page)).z, { timeout: 40_000 })
    .toBeLessThan(before.z - 5);
  await page.keyboard.up("KeyW");
});

test("a hunt can be played to the end in the browser", async ({ page }, info) => {
  await page.goto("/?bot&seed=1");
  await expect.poll(async () => (await state(page)).time, { timeout: 40_000 }).toBeGreaterThan(0.5);
  for (const shot of ["charge", "hook", "fight"]) {
    await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(14));
    await page.waitForTimeout(400);
    await picture(page, info, shot);
  }
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(900));
  expect((await state(page)).outcome).toBe("won");
  await expect(page.locator("#title")).toHaveText("The heart is yours", { timeout: 40_000 });
});

test("the inside can be played to the end, and the heart can be spared", async ({ page }, info) => {
  await page.goto("/?bot=spare&inside&seed=2");
  for (const shot of ["shallows", "terrace", "guardian"]) {
    await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(22));
    await page.waitForTimeout(400);
    await picture(page, info, shot);
  }
  // Two actions and their keys. What each one brings is only told afterwards.
  expect(await page.locator("#mercy span").allTextContents()).toEqual(["Take it", "Spare it"]);
  await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.skip(900));
  await expect(page.locator("#title")).toHaveText("You let it live", { timeout: 40_000 });
  await page.getByRole("button", { name: "Click to walk out" }).click();
  await expect(page.locator("#where")).toHaveText("On the shore. Breakpalm sleeps", {
    timeout: 40_000,
  });
  expect((await state(page)).outcome).toBe("calm");
});

test("the dead body can be climbed, emptied and left with its goods", async ({ page }, info) => {
  const skip = (seconds: number) =>
    page.evaluate((s) => (window as unknown as { hunt: Hunt }).hunt.skip(s), seconds);
  await page.goto("/?bot&inside&seed=2");
  await skip(900);
  const walkOut = page.getByRole("button", { name: "Click to walk out" });
  await walkOut.click({ timeout: 40_000 });
  await expect(page.locator("#where")).toHaveText("On the shore. Breakpalm is dead", {
    timeout: 40_000,
  });
  expect((await state(page)).outcome).toBe("calm");
  await picture(page, info, "body");
  const inBody = () =>
    page.evaluate(() => !!(window as unknown as { hunt: Hunt }).hunt.hall?.carried);
  await expect
    .poll(
      async () => {
        await skip(1);
        return inBody();
      },
      { timeout: 60_000, intervals: [50] },
    )
    .toBe(true);
  await picture(page, info, "dungeon");
  await skip(300);
  await expect(page.locator("#title")).toHaveText("Back in the daylight", { timeout: 40_000 });
  const { stone, oil } = await page.evaluate(
    () => (window as unknown as { hunt: Hunt }).hunt.spoils,
  );
  // Breakpalm is full of stone, with a little lamp oil.
  expect(oil).toBeGreaterThan(0);
  expect(stone).toBeGreaterThan(oil);
  await expect(page.locator("#spoils")).toContainText(`+${stone} stone`);
});

for (const [map, name, goal] of [
  [1, "second", "Tear two ringed plates off the wheel"],
  [2, "third", "Tear two shutters off its sides"],
] as const)
  test(`the ${name} hunt can be played from its start to the body`, async ({ page }, info) => {
    const skip = (seconds: number) =>
      page.evaluate((s) => (window as unknown as { hunt: Hunt }).hunt.skip(s), seconds);
    await page.goto(`/?bot&map=${map}&seed=1`);
    await expect(page.locator("#goal")).toHaveText(goal, { timeout: 40_000 });
    await skip(20);
    await picture(page, info, `${name} giant`);
    await skip(900);
    expect((await state(page)).outcome).toBe("won");
    await expect(page.locator("#title")).toHaveText("The heart is yours", { timeout: 40_000 });
    await page.getByRole("button", { name: "Click to walk out" }).click();
    await expect(page.locator("#where")).toHaveText(/^On the shore\. .* is dead$/, {
      timeout: 40_000,
    });
    await expect(page.locator(".mark:not([hidden]) b").first()).toContainText("Way in");
    await picture(page, info, `${name} body`);
  });

test("the mouse hooks the plate under the crosshair", async ({ page }) => {
  await page.goto("/?seed=1");
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await page.evaluate(() => {
    const { world, me, controls } = (window as unknown as { hunt: Hunt }).hunt;
    const plate = world.giant.plates[1].box.pos;
    me.pos.x = plate.x;
    me.pos.z = plate.z + 30;
    controls.yaw = Math.PI;
    controls.pitch = Math.atan2(plate.y - 2, 32);
  });
  await expect(page.locator("#cross")).toHaveClass("plate", { timeout: 40_000 });
  await page.mouse.down({ button: "right" });
  await expect.poll(async () => (await state(page)).state, { timeout: 40_000 }).toBe("tether");
  await expect(page.locator("#cable")).toBeVisible();
  const bars = await page.locator("#cable").boundingBox();
  const hint = await page.locator("#hint").boundingBox();
  expect(bars!.y + bars!.height).toBeLessThan(hint!.y);
  await expect(page.locator("#cable")).toBeVisible();
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => (await state(page)).state, { timeout: 40_000 }).not.toBe("tether");
});

test("mouse and keys cut, wind up and wrench off a plate of Breakpalm", { tag: "@quick" }, async ({
  page,
}) => {
  await page.goto("/?seed=1&manual");
  await page.getByText("Controls", { exact: true }).click();
  await expect(page.locator("#keys")).toContainText("heavy blow");
  await expect(page.locator("#keys").getByText("Strike, haul")).toBeHidden();
  await page.getByText("Controls", { exact: true }).click();
  await page.getByRole("button", { name: "Click to hunt" }).click();
  await page.evaluate(() => {
    const { world, me, controls } = (window as unknown as { hunt: Hunt }).hunt;
    const plate = world.giant.plates[1].box.pos;
    me.pos.x = plate.x;
    me.pos.z = plate.z + 30;
    controls.yaw = Math.PI;
    controls.pitch = Math.atan2(plate.y - 2, 32);
  });
  /** Four steps of the rules for each picture, as on a slow computer. Without a graphics card every picture is dear. */
  const play = (steps: number) =>
    page.evaluate((steps) => {
      const { controls, draw } = (window as unknown as { hunt: Hunt }).hunt;
      for (let left = steps; left > 0; left -= 4) {
        controls.active = true;
        draw((Math.min(4, left) * 1000) / 60);
      }
    }, steps);
  /** How much of the plate in reach is cut, or sets that share. */
  const cut = (share?: number) =>
    page.evaluate((share) => {
      type Worn = { tear: number; toughness: number; broken: boolean };
      const { world, me } = (
        window as unknown as {
          hunt: {
            world: { giant: { plates: Worn[] }; plateNear(f: unknown, look: unknown): Worn | null };
            me: { pos: { clone(): unknown }; cut: { plate: Worn } | null };
          };
        }
      ).hunt;
      const plate = me.cut?.plate ?? world.plateNear(me, me.pos.clone());
      if (!plate) return -1;
      if (share !== undefined) plate.tear = plate.toughness * share;
      return plate.broken ? 1 : plate.tear / plate.toughness;
    }, share);
  await play(60);
  // The camera sits beside the hunter, so aim from there.
  await page.evaluate(() => {
    const { world, view, controls } = (window as unknown as { hunt: Hunt }).hunt;
    const plate = world.giant.plates[1].box.pos;
    const eye = view.camera.position;
    const [x, y, z] = [plate.x - eye.x, plate.y - eye.y, plate.z - eye.z];
    controls.yaw = Math.atan2(x, z);
    controls.pitch = Math.atan2(y, Math.hypot(x, z));
  });
  await play(2);
  await page.mouse.click(640, 360, { button: "right" });
  await play(90);
  expect((await state(page)).state).toBe("climb");
  await expect(page.locator("#cable-text")).toHaveText("Whole armour");
  await expect(page.locator("#hint")).toContainText("Three quick taps of left mouse");
  // A click shorter than one picture still counts.
  await page.mouse.click(640, 360);
  await play(20);
  expect(await cut()).toBeGreaterThan(0);
  for (let i = 0; i < 2; i++) {
    await page.mouse.click(640, 360);
    await play(20);
  }
  await expect(page.locator("#cable-text")).toHaveText("Seam open");
  await expect(page.locator("#hint")).toContainText("Seam open");

  const before = await cut(0.5);
  await page.mouse.down();
  await play(50);
  await expect(page.locator("#hint")).toHaveText("Let go!");
  expect(await cut()).toBeCloseTo(before);
  await page.mouse.up();
  await play(40);
  expect(await cut()).toBeGreaterThan(before + 0.03);
  await expect(page.locator("#cable-text")).toHaveText("Cracked");

  await cut(0.8);
  await play(2);
  await expect(page.locator("#cable-text")).toHaveText("Loose");
  await page.mouse.click(640, 360, { button: "right" });
  await play(10);
  await expect(page.locator("#hint")).toContainText("wrench");
  await page.keyboard.press("Space");
  await play(30);
  expect(await cut()).toBe(1);
});

test("where plates are torn with the cable, the knives stay sheathed and the keys say haul", async ({
  page,
}) => {
  for (const map of [0, 1, 2]) {
    await page.goto(`/?seed=1&manual&map=${map}`);
    const isSheathed = await page.evaluate(
      () =>
        (window as unknown as { hunt: { view: { hunters: { isSheathed: boolean } } } }).hunt.view
          .hunters.isSheathed,
    );
    expect(isSheathed).toBe(map > 0);
    await page.getByText("Controls", { exact: true }).click();
    const keys = await page.locator("#keys").innerText();
    expect(keys.includes("Strike, haul")).toBe(map > 0);
    expect(keys.includes("heavy blow")).toBe(map === 0);
  }
});

test("the game can be played with two thumbs", async ({ browser }) => {
  const phone = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await phone.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?seed=1");
  await page.getByRole("button", { name: "Tap to hunt" }).tap();
  const hook = page.getByRole("button", { name: "Hook", exact: true });
  await expect(hook).toBeVisible();
  const touch = (type: string, id: number, x: number, y: number) =>
    page.evaluate(
      ([type, id, x, y]) => {
        const at = document.elementFromPoint(x as number, y as number)!;
        at.dispatchEvent(
          new PointerEvent(type as string, {
            pointerId: id as number,
            pointerType: "touch",
            clientX: x as number,
            clientY: y as number,
            bubbles: true,
          }),
        );
      },
      [type, id, x, y],
    );
  const before = await state(page);
  await touch("pointerdown", 1, 150, 250);
  await touch("pointermove", 1, 150, 180);
  await expect
    .poll(async () => (await state(page)).z, { timeout: 40_000 })
    .toBeLessThan(before.z - 5);
  await touch("pointerup", 1, 150, 180);

  // In the air beside the giant, a thumb on the hook button swings. Stepped by hand and without
  // plates: on the clock of a slow computer the thumb catches something else every time.
  await page.goto("/?seed=1&manual");
  await page.getByRole("button", { name: "Tap to hunt" }).tap();
  const states = await hook.evaluate((button) => {
    const { world, me, controls, draw } = (window as unknown as { hunt: Hunt }).hunt;
    const thumb = (type: string) =>
      button.dispatchEvent(
        new PointerEvent(type, { pointerId: 2, pointerType: "touch", bubbles: true }),
      );
    const wait = (frames: number) => {
      for (let i = 0; i < frames; i++) draw(1000 / 60);
      return me.state;
    };
    wait(60);
    const { torso, plates } = world.giant;
    for (const plate of plates) plate.broken = true;
    Object.assign(me.pos, { x: torso.pos.x + 48, y: torso.pos.y - 8, z: torso.pos.z });
    me.state = "air";
    controls.yaw = -Math.PI / 2;
    controls.pitch = 0.1;
    wait(5);
    thumb("pointerdown");
    const held = wait(20);
    // The same thumb slides onto Up, and the reel turns.
    wait(60);
    const up = [...document.querySelectorAll("#touch button")].find((b) => b.textContent === "Up")!;
    const at = up.getBoundingClientRect();
    const pitch = controls.pitch;
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 2,
        pointerType: "touch",
        clientX: at.x + at.width / 2,
        clientY: at.y + at.height / 2,
      }),
    );
    wait(20);
    const risen = me.state === "swing" && me.reel > 0;
    const steady = Math.abs(controls.pitch - pitch) < 0.01;
    thumb("pointerup");
    return [held, risen, steady, wait(2)];
  });
  expect(states).toEqual(["swing", true, true, "air"]);
  await phone.close();
});

for (const place of ["outside", "inside"])
  test(`the full picture ${place} draws without errors`, async ({ page }) => {
    await page.goto(`/?bot&manual&seed=1&picture=full&${place}`);
    const drawn = await page.evaluate(() => {
      const { skip, draw, view } = (window as unknown as { hunt: Hunt }).hunt;
      skip(14);
      draw(16);
      return { shadows: view.quality.shadows, triangles: view.renderer.info.render.triangles };
    });
    expect(drawn.shadows).toBe(true);
    expect(drawn.triangles).toBeGreaterThan(20_000);
  });

test("a browser without 3D gets an explanation", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/?seed=1");
  await expect(page.locator("#title")).toHaveText("No 3D here");
  await expect(page.locator("#play")).toBeHidden();
  errors = [];
});

test("M changes who plays the music, and the choice is remembered", async ({ page }) => {
  await page.goto("/?seed=7");
  await expect(page.locator("#music")).toHaveText("M, now voices");
  await page.click("#play");
  for (const now of ["strings", "horns", "off", "voices", "strings"]) {
    await page.keyboard.press("m");
    await page.waitForTimeout(400);
    await expect(page.locator("#music")).toHaveText(`M, now ${now}`);
  }
  await page.reload();
  await expect(page.locator("#music")).toHaveText("M, now strings");
});

test("a newcomer who looks away is told to look around", async ({ page }) => {
  await page.goto("/?seed=7");
  await page.click("#play");
  const look = (yaw: number) =>
    page.evaluate((y) => {
      (window as unknown as { hunt: Hunt }).hunt.controls.yaw = y;
    }, yaw);
  const yaw = await page.evaluate(() => (window as unknown as { hunt: Hunt }).hunt.controls.yaw);
  await expect(page.locator("#hint")).toHaveText("Run with the company. W to move");
  await look(yaw + Math.PI);
  // Who knows the hook already hears that it is behind them: see `newcomer.test.ts`.
  await expect(page.locator("#hint")).toHaveText("Move the mouse to look around");
  await look(yaw);
  await expect(page.locator("#hint")).toHaveText("Run with the company. W to move");
});

for (const [width, height] of [
  [844, 390],
  [390, 844],
])
  test(`the giant is introduced beside the goal on a phone of ${width} by ${height}`, async ({
    browser,
  }) => {
    const phone = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });
    const page = await phone.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/?seed=1&manual&map=2");
    await page.getByRole("button", { name: "Tap to hunt" }).tap();
    /** Six steps of the rules for each picture. Without a graphics card every picture is dear. */
    const play = (steps: number) =>
      page.evaluate((steps) => {
        const { controls, draw } = (window as unknown as { hunt: Hunt }).hunt;
        for (let left = steps; left > 0; left -= 6) {
          controls.active = true;
          draw((Math.min(6, left) * 1000) / 60);
        }
      }, steps);
    await play(30);
    const intro = page.locator("#intro");
    await expect(intro).toContainText("Hushbill");
    const box = (await intro.boundingBox())!;
    for (const other of ["#goal", "#hint", "#town", "#you", "#cross", "#touch .hook"]) {
      const o = await page.locator(other).boundingBox();
      if (!o) continue;
      const isClear =
        o.x >= box.x + box.width ||
        o.x + o.width <= box.x ||
        o.y >= box.y + box.height ||
        o.y + o.height <= box.y;
      expect(isClear, `${other} is free`).toBe(true);
    }
    expect(box.y + box.height).toBeLessThan(height);
    await play(620);
    await expect(intro).toBeHidden();
    await phone.close();
  });

for (const [width, height, isPhone] of [
  [1280, 720, false],
  [844, 390, true],
  [390, 844, true],
] as const)
  test(`the title fits on ${width} by ${height} and a click anywhere starts the hunt`, async ({
    browser,
  }) => {
    const device = await browser.newContext({
      viewport: { width, height },
      hasTouch: isPhone,
      isMobile: isPhone,
    });
    const page = await device.newPage();
    await page.goto("/?seed=1&manual");
    const play = page.getByRole("button", { name: isPhone ? "Tap to hunt" : "Click to hunt" });
    for (const part of [
      page.locator("#title"),
      play,
      page.getByRole("link", { name: "Town", exact: true }),
      page.getByRole("link", { name: "Hunter", exact: true }),
    ])
      await expect(part).toBeInViewport({ ratio: 1 });
    const menu = page.locator("#menu");
    expect(await menu.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
    if (isPhone) await expect(page.locator("#controls")).toBeHidden();
    else {
      // The first click beside an open panel only closes it.
      await page.locator("#controls summary").click();
      await expect(page.locator("#more")).toBeInViewport({ ratio: 1 });
      await menu.click({ position: { x: 20, y: 20 } });
      await expect(page.locator("#more")).toBeHidden();
      await expect(menu).toBeVisible();
    }
    await menu.click({ position: { x: 20, y: 20 } });
    await expect(menu).toBeHidden();
    await expect(page.locator("#you")).toBeVisible();
    // What the browser does when somebody leaves the hunt with Escape. Not every one holds the mouse
    // in a test, and then it says nothing by itself.
    await page.evaluate(() => {
      if (document.pointerLockElement) document.exitPointerLock();
      else document.dispatchEvent(new Event("pointerlockchange"));
    });
    await expect(page.locator("#title")).toHaveText("Paused");
    await expect(page.locator("#you")).toBeHidden();
    await page.getByRole("button", { name: `${isPhone ? "Tap" : "Click"} to go on` }).click();
    await expect(menu).toBeHidden();
    await expect(page.locator("#you")).toBeVisible();
    await device.close();
  });
