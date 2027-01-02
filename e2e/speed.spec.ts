import { expect, test } from "@playwright/test";

test("?speed measures by itself and gives a result to copy", async ({ page, context }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/?speed=2");
  await expect(page.locator("#speed-line")).toContainText("Measuring. Keep this window in front.", {
    timeout: 60_000,
  });
  await expect(page.locator("#menu")).toBeHidden();
  // Straight into the fixed hunt, past the title screen and without the opening.
  const hunt = await page.evaluate(() => {
    const { world } = (window as unknown as { hunt: { world: { map: number; opening: unknown } } })
      .hunt;
    return { map: world.map, opening: !!world.opening };
  });
  expect(hunt).toEqual({ map: 0, opening: false });

  const copy = page.getByRole("button", { name: "Copy the result" });
  await expect(copy).toBeVisible({ timeout: 200_000 });
  await expect(page.locator("#speed p", { hasText: "Run this twice." })).toBeVisible();
  await expect(page.getByText("Opening to first picture")).toBeVisible();
  await expect(page.locator("#speed p", { hasText: "second part was added" })).toBeVisible();
  await copy.click();
  await expect(page.getByRole("status")).toHaveText("Copied.");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text.length).toBeLessThan(12_000);
  expect(text).toContain("Pictures a second");
  const result = JSON.parse(text.trim().split("\n").pop()!);
  expect(result.counts).toBe(true);
  const { script, world, view, first, second } = result.marks;
  expect([script, world, view, first, second]).toEqual(
    [script, world, view, first, second].sort((a, b) => a - b),
  );
  expect(second).toBeGreaterThan(0);
  expect(result.entered).not.toBeNull();
  expect(typeof result.blocked).toBe("number");
  expect(result.files.length).toBeGreaterThan(0);
  for (const part of ["fight", "entry", "inside"])
    expect(result.parts[part].pictures).toBeGreaterThan(0);
  expect(result.slowest.length).toBeGreaterThan(0);
  expect(result.slowest.length).toBeLessThanOrEqual(40);

  // Without a clipboard the text is there to copy by hand.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
  });
  await copy.click();
  const area = page.getByLabel("The result as text");
  await expect(area).toBeVisible();
  const chosen = await area.evaluate((a: HTMLTextAreaElement) =>
    a.value.slice(a.selectionStart, a.selectionEnd),
  );
  expect(chosen).toBe(text.replaceAll("\r\n", "\n"));
  expect(errors).toEqual([]);
});
