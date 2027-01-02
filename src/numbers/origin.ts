import { type Report, SITE, TAG } from "./format";

/** Parameters of the address that only we use, to look at one part of the game or to check it. */
export const TOOLS = [
  "bot",
  "seed",
  "map",
  "inside",
  "hollow",
  "body",
  "spared",
  "friends",
  "manual",
  "picture",
  "replay",
  "company",
  "opening",
  "speed",
];
/** Marks that other sites add to a link. */
const MARKS = ["from", "fbclid", "gclid", "igshid", "si", "t", "s", "ref"];

export const hasTools = (query: URLSearchParams) => TOOLS.some((tool) => query.has(tool));

export const playerOf = (webdriver: boolean, query: URLSearchParams): Report["player"] =>
  webdriver || hasTools(query) ? "computer" : "person";

const hostOf = (name: string) => name.toLowerCase().replace(/^www\./, "");

export function addressOf(text: string) {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** Only the name of the site that led here. */
export function siteOf(referrer: string, own: string) {
  const address = addressOf(referrer);
  if (!address) return "";
  const host = hostOf(address.hostname);
  return host !== hostOf(own) && SITE.test(host) ? host : "";
}

export function tagOf(query: URLSearchParams) {
  for (const name of ["from", "utm_source"]) {
    const tag = query.get(name);
    if (tag !== null && TAG.test(tag)) return tag;
  }
  return "";
}

const isMark = (name: string) => MARKS.includes(name) || name.startsWith("utm_");

/** The search part of an address without the marks of links. What stays is left as it was written. */
export function withoutMarks(search: string) {
  const parts = search.replace(/^\?/, "").split("&");
  const kept = parts.filter((part) => !isMark([...new URLSearchParams(part).keys()][0] ?? ""));
  if (kept.length === parts.length) return search;
  const rest = kept.filter(Boolean).join("&");
  return rest ? `?${rest}` : "";
}

export interface Signals {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
}
export const refuses = ({ doNotTrack, globalPrivacyControl }: Signals) =>
  doNotTrack === "1" || globalPrivacyControl === true;
