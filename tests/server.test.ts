import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyTowns, serveTowns, unreadable } from "../server/town";
import { MOST_PLATES, type Town } from "../src/sim/town";

let clock = 0;
let server: ReturnType<typeof serveTowns>;
beforeEach(() => {
  clock = 1_000_000;
  server = serveTowns({ data: ":memory:", dist: "src", now: () => clock });
});
afterEach(() => server.stop());

interface Answer {
  key: string;
  town: Town;
  error?: string;
  won?: Town["goods"];
  mates: string[];
}
async function post(action: string, key = "", body: unknown = {}) {
  const r = await fetch(`${server.url}/api/${action}`, {
    method: "POST",
    headers: key ? { authorization: `Bearer ${key}` } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: r.status, ...((await r.json()) as Answer) };
}

test("a town is kept, grows while nobody looks and answers only to its key", async () => {
  const { key } = await post("new");
  expect((await post("hunter", key, { name: "Ren", dye: "moss" })).town.hunter?.name).toBe("Ren");
  expect((await post("build", key, { id: "sawmill" })).status).toBe(200);
  clock += 20_000;
  const later = await post("town", key);
  expect(later.town.levels.sawmill).toBe(1);
  expect((await post("town", "wrong")).status).toBe(401);
  expect((await post("town")).status).toBe(401);
});

test("the server decides what a hunt brings home", async () => {
  const { key } = await post("new");
  const won = { plates: 5, ending: "take" };
  expect((await post("finish", key, won)).error).toBe("No hunt is under way");
  await post("hunt", key);
  clock += 5_000;
  expect((await post("finish", key, won)).error).toBe("That hunt was too short");
  clock += 120_000;
  expect((await post("finish", key, { ...won, plates: 700 })).status).toBe(400);
  expect((await post("finish", key, won)).won?.bronze).toBe(300);
  // The same hunt does not pay twice.
  const again = await post("finish", key, won);
  expect(again.status).toBe(409);
  expect((await post("town", key)).town.goods.bronze).toBe(300);
});

test("a hunt pays before the hunter has a name, and the name comes afterwards", async () => {
  const { key } = await post("new");
  expect((await post("hunt", key)).status).toBe(200);
  clock += 120_000;
  const first = await post("finish", key, { plates: 5, ending: "take" });
  expect(first.won?.bronze).toBe(300);
  expect(first.town).toMatchObject({ hunter: null, hunts: 1 });
  const named = await post("hunter", key, { name: "Ren", dye: "moss" });
  expect(named.town).toMatchObject({ hunter: { name: "Ren" }, hunts: 1, goods: { bronze: 300 } });
});

test("a hunt that tore off every plate pays and brings the giant down", async () => {
  const { key } = await post("new");
  await post("hunt", key);
  clock += 120_000;
  const clean = { plates: MOST_PLATES, ending: "take" };
  expect((await post("finish", key, { ...clean, plates: MOST_PLATES + 1 })).status).toBe(400);
  const { won, town } = await post("finish", key, clean);
  expect(won?.bronze).toBe(30 * MOST_PLATES + 150);
  expect(town.round.phase).toBe("gather");
});

test("goods come out of a fallen giant only, and not faster than people can carry", async () => {
  const { key } = await post("new");
  const goods = { timber: 60, stone: 50, bronze: 40 };
  expect((await post("haul", key, { goods })).error).toBe("No giant lies on your shore");
  await post("hunt", key);
  clock += 120_000;
  expect((await post("haul", key, { goods })).status).toBe(409);
  await post("finish", key, { plates: 2, ending: "take" });
  expect((await post("haul", key, { goods })).error).toBe("That was too quick");
  clock += 110_000;
  for (const bad of [{ ...goods, bronze: -5 }, { ...goods, bronze: 0.5 }, { timber: 5 }, null])
    expect((await post("haul", key, { goods: bad })).status).toBe(400);
  expect((await post("haul", key, { goods })).won).toEqual({ ...goods, hide: 0, oil: 0 });
  // The same goods cannot be sent twice.
  expect((await post("haul", key, { goods })).status).toBe(409);
  expect((await post("town", key)).town.goods.bronze).toBe(60 + 150 + 40);
  await post("hunt", key);
  clock += 110_000;
  expect((await post("haul", key, { goods })).error).toBe("No giant lies on your shore");
});

test("orders sent at the same moment are paid for one by one", async () => {
  const { key } = await post("new");
  const all = await Promise.all(
    Array.from({ length: 8 }, () => post("build", key, { id: "sawmill" })),
  );
  expect(all.filter((r) => r.status === 200)).toHaveLength(2);
  const { town } = await post("town", key);
  // The stock pays for two levels: 40 and then 70 timber out of 120.
  expect(town.goods.timber).toBe(10);
  expect(town.queue).toHaveLength(2);
});

test("bad requests are refused without harm", async () => {
  const { key } = await post("new");
  expect((await post("build", key, { id: "constructor" })).status).toBe(400);
  expect((await post("build", key, "{")).status).toBe(400);
  expect((await post("build", key, "null")).status).toBe(400);
  expect((await post("build", key, { id: "x".repeat(5000) })).status).toBe(413);
  expect((await post("nothing", key)).status).toBe(404);
  for (const path of ["/..%2fpackage.json", "/%2e%2e/package.json", "/%", "/town.sqlite"])
    expect((await fetch(server.url + path)).status).toBe(404);
});

test("the shore shows other towns without their keys", async () => {
  const { key } = await post("new");
  await post("hunter", key, { name: "Ren", dye: "ash" });
  await post("build", key, { id: "sawmill" });
  clock += 20_000;
  await post("town", key);
  const text = await (await fetch(`${server.url}/api/shore`)).text();
  expect(JSON.parse(text).towns).toMatchObject([{ name: "Ren", levels: { sawmill: 1 } }]);
  expect(text).not.toContain(key);
});

test("the portal opens with real goods only, and leads on once", async () => {
  const { key } = await post("new");
  expect((await post("give", key)).error).toBe("The giant still stands");
  expect((await post("onward", key)).status).toBe(409);
  await post("hunt", key);
  clock += 120_000;
  await post("finish", key, { plates: 7, ending: "take" });
  expect((await post("onward", key)).error).toBe("The portal is not open yet");
  // Each gift is real, and too little. One trip into the body is enough.
  await post("give", key);
  expect((await post("town", key)).town.round.phase).toBe("gather");
  clock += 60_000;
  await post("haul", key, { goods: { timber: 4, stone: 0, bronze: 3 } });
  const { town } = await post("town", key);
  expect(town.round.phase).toBe("portal");
  expect((await post("onward", key)).town.round).toMatchObject({ map: 1, phase: "hunt" });
  expect((await post("onward", key)).status).toBe(409);
});

/** A new town whose first giant has just fallen. */
async function arrive(name: string) {
  const { key } = await post("new");
  await post("hunter", key, { name, dye: "moss" });
  await post("hunt", key);
  clock += 120_000;
  await post("finish", key, { plates: 7, ending: "take" });
  return key;
}
const see = async (key: string) => {
  const { town, mates } = await post("town", key);
  return { ...town.round, mates };
};
/** Comes back out of the body, with next to nothing. */
async function trip(key: string) {
  clock += 60_000;
  return post("haul", key, { goods: { timber: 3, stone: 0, bronze: 2 } });
}

test("towns on the same map share one portal, and anyone's trip opens it for all of them", async () => {
  const ren = await arrive("Ren");
  const ash = await arrive("Ash");
  expect(await see(ren)).toMatchObject({ people: 2, mates: ["Ash"], phase: "gather" });
  // What one gives from the town is there for both.
  const { won } = await post("give", ren);
  expect((await see(ash)).given).toEqual(won!);
  expect((await see(ash)).phase).toBe("gather");
  const back = await trip(ren);
  expect(back.won).toEqual({ timber: 3, stone: 0, bronze: 2, hide: 0, oil: 0 });
  expect(back.town.round.phase).toBe("portal");
  expect((await see(ash)).phase).toBe("portal");
  expect((await post("onward", ren)).town.round).toMatchObject({ map: 1, phase: "hunt" });
  // The one who stayed can still follow, and someone new starts a goal of their own.
  expect((await see(ash)).phase).toBe("portal");
  const late = await arrive("Late");
  expect(await see(late)).toMatchObject({ phase: "gather", people: 1, mates: [] });
  expect((await post("onward", ash)).town.round.map).toBe(1);
});

test("nobody waits for a crowd or for someone who left, and gifts stay", async () => {
  const gone = await arrive("Gone");
  const ren = await arrive("Ren");
  const { won } = await post("give", gone);
  expect(await see(ren)).toMatchObject({ people: 2 });
  clock += 601_000;
  expect(await see(ren)).toMatchObject({ people: 1, given: won!, mates: [] });
  await trip(ren);
  expect((await see(ren)).phase).toBe("portal");
  // Once open it stays open, also when the other one is back.
  expect((await see(gone)).phase).toBe("portal");
  expect((await see(ren)).phase).toBe("portal");
});

test("a camp holds eight towns", async () => {
  const keys: string[] = [];
  for (let i = 0; i < 9; i++) {
    keys.push(await arrive(`Hunter ${"abcdefghi"[i]}`));
    for (const key of keys) await post("town", key);
  }
  expect((await see(keys[0])).people).toBe(8);
  expect((await see(keys[8])).people).toBe(1);
  // Later only the ninth is still there, so someone new joins that camp and not the empty one.
  clock += 601_000;
  await post("town", keys[8]);
  expect((await see(await arrive("New"))).mates).toEqual(["Hunter i"]);
});

test("behind a gateway, the limit on new towns counts each visitor", async () => {
  const many = async (url: string, from: (i: number) => string) => {
    const codes = new Set<number>();
    for (let i = 0; i < 31; i++) {
      const headers = { "x-forwarded-for": from(i) };
      codes.add((await fetch(`${url}/api/new`, { method: "POST", headers })).status);
    }
    return codes.has(429);
  };
  const gate = serveTowns({ data: ":memory:", proxy: true, now: () => clock });
  expect(await many(gate.url, (i) => `10.0.0.${i}`)).toBe(false);
  // Only the last address is from the gateway, so making up others does not help.
  expect(await many(gate.url, (i) => `1.1.1.${i}, 20.0.0.1`)).toBe(true);
  gate.stop();
  expect(await many(server.url, (i) => `10.0.0.${i}`)).toBe(true);
});

test("the server works out what a better hook costs", async () => {
  const { key } = await post("new");
  expect((await post("improve", key, { id: "barbs" })).error).toBe("Needs a forge in your town");
  expect((await post("improve", key, { id: "toString" })).status).toBe(400);
  await post("hunt", key);
  clock += 120_000;
  await post("finish", key, { plates: 7, ending: "take" });
  await post("build", key, { id: "forge" });
  clock += 60_000;
  const { town } = await post("improve", key, { id: "barbs" });
  expect(town.gear.hook.barbs).toBe(1);
  // 360 from the hunt, 60 for the forge, 30 for the barbs.
  expect(town.goods.bronze).toBe(270);
});

test("a copy made while the server runs opens the same town on an empty server", async () => {
  const folder = mkdtempSync(join(tmpdir(), "backup-"));
  const open = (data: string) => serveTowns({ data, now: () => clock });
  try {
    server.stop();
    server = open(join(folder, "live"));
    const { key } = await post("new");
    await post("hunter", key, { name: "Ren", dye: "moss" });
    const copy = Bun.gunzipSync(await copyTowns(join(folder, "live")));
    await post("hunter", key, { name: "Later", dye: "moss" });
    await Bun.write(join(folder, "restored"), copy);
    server.stop();
    server = open(join(folder, "restored"));
    expect((await post("town", key)).town.hunter?.name).toBe("Ren");
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("a version finds the towns it cannot read before it goes online", async () => {
  const folder = mkdtempSync(join(tmpdir(), "check-"));
  const data = join(folder, "towns");
  try {
    server.stop();
    server = serveTowns({ data });
    await post("new");
    expect(unreadable(data)).toBe(0);
    const db = new Database(data);
    db.run("INSERT INTO towns (secret, state, seen) VALUES ('x', '{}', 0)");
    db.close();
    expect(unreadable(data)).toBe(1);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("a browser keeps the built files, asks again for the pages and keeps no answers", async () => {
  const dist = mkdtempSync(join(tmpdir(), "dist-"));
  mkdirSync(join(dist, "assets"));
  for (const name of ["index", "town", "hunter"])
    writeFileSync(join(dist, `${name}.html`), "<head></head>");
  writeFileSync(join(dist, "assets/index-Ab12.js"), "1");
  const own = serveTowns({ data: ":memory:", dist, now: () => clock });
  try {
    const rule = async (path: string) => {
      const answer = await fetch(own.url + path);
      return [answer.status, answer.headers.get("cache-control")];
    };
    expect(await rule("/assets/index-Ab12.js")).toEqual([
      200,
      "public, max-age=31536000, immutable",
    ]);
    for (const path of ["/", "/town.html", "/hunter.html"])
      expect(await rule(path)).toEqual([200, "no-cache"]);
    expect(await rule("/api/health")).toEqual([200, "no-store"]);
    // A file that is not there may come with the next version.
    expect(await rule("/assets/index-Cd34.js")).toEqual([404, null]);
  } finally {
    own.stop();
    rmSync(dist, { recursive: true });
  }
});
