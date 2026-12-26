// Pictures of a product, to know it on the shelf: the main photo of its
// Wikipedia article in several languages and, when those are few, photos from
// Wikimedia Commons whose title is little more than the product's name.
// Free, no key, straight from the phone. Only for products the dictionary
// knows: any other text could bring anything.

import { normalize } from "./suggestRank.ts";

export interface ProductPhoto {
  url: string;
  /** Author and licence, as the licences ask. */
  credit: string;
}

const WIKIS = ["en", "es", "pl", "de", "fr", "it"];
const MAX = 8;
const ENOUGH = 3;

interface Page {
  title: string;
  pageimage?: string;
  pageprops?: { disambiguation?: string };
  imageinfo?: Array<{ thumburl?: string; url: string; mime: string; extmetadata?: Record<string, { value: string }> }>;
}

async function wiki(host: string, params: Record<string, string>): Promise<Page[]> {
  const query = new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*", ...params });
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 10_000);
  const res = await fetch(`https://${host}/w/api.php?${query}`, { signal: stop.signal, referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`${host}: ${res.status}`);
  const body = await res.json() as { error?: { info: string }; query?: { pages?: Page[] } };
  if (body.error) throw new Error(`${host}: ${body.error.info}`);
  return body.query?.pages ?? [];
}

/** File names, the ones more languages agree on first. */
export function byAgreement(files: string[]): string[] {
  const votes = new Map<string, number>();
  for (const f of files) votes.set(f, (votes.get(f) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1]).map(([f]) => f);
}

/** "File:Blue garbage bag 02.jpg" for "garbage bag": yes. A longer title, or
 *  words after the name ("Milk truck"), is something else. */
export function titleIsProduct(title: string, name: string): boolean {
  const words = (s: string) => normalize(s).split(/[^\p{L}]+/u).filter(w => w.length > 1);
  const all = words(title.replace(/^File:/, "").replace(/\.\w+$/, ""));
  const wanted = words(name);
  return wanted.length > 0 && all.length >= wanted.length && all.length <= wanted.length + 1
    && all.slice(-wanted.length).every((a, i) => a === wanted[i] || a === wanted[i] + "s");
}

const INFO = { prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: "960", iiextmetadatafilter: "Artist|LicenseShortName" };

function toPhoto(page: Page): ProductPhoto | null {
  const info = page.imageinfo?.[0];
  // Drawings and diagrams are SVG or PNG.
  if (!info || !/^image\/(jpeg|webp)$/.test(info.mime)) return null;
  const author = new DOMParser().parseFromString(info.extmetadata?.Artist?.value ?? "", "text/html").body.textContent ?? "";
  return {
    url: info.thumburl ?? info.url,
    credit: [author.replace(/\s+/g, " ").trim().slice(0, 60), info.extmetadata?.LicenseShortName?.value, "Wikimedia Commons"].filter(Boolean).join(" · "),
  };
}

async function search(names: Record<string, string>): Promise<ProductPhoto[]> {
  const asked = await Promise.allSettled(WIKIS.filter(l => names[l]).map(async l => {
    const pages = await wiki(`${l}.wikipedia.org`, {
      titles: names[l][0].toUpperCase() + names[l].slice(1), redirects: "1",
      prop: "pageimages|pageprops", ppprop: "disambiguation", piprop: "name", pilicense: "free",
    });
    return pages.filter(p => p.pageimage && !p.pageprops).map(p => p.pageimage!);
  }));
  const files = byAgreement(asked.flatMap(r => (r.status === "fulfilled" ? r.value : []))).slice(0, MAX);
  let failed = asked.some(r => r.status === "rejected");

  const photos: ProductPhoto[] = [];
  const add = (found: Array<ProductPhoto | null>) => {
    for (const p of found) if (p && photos.length < MAX && !photos.some(x => x.url === p.url)) photos.push(p);
  };
  if (files.length) {
    try {
      const pages = await wiki("commons.wikimedia.org", { titles: files.map(f => "File:" + f).join("|"), ...INFO });
      // The answer comes in its own order.
      const byName = new Map(pages.map(p => [p.title.replace(/^File:/, "").replace(/ /g, "_"), p]));
      add(files.map(f => byName.get(f)).map(p => (p ? toPhoto(p) : null)));
    } catch { failed = true; }
  }
  if (photos.length < ENOUGH) {
    try {
      const name = names.en.replace(/["\\]/g, " ");
      const pages = await wiki("commons.wikimedia.org", {
        generator: "search", gsrnamespace: "6", gsrlimit: "30", gsrsearch: `filetype:bitmap intitle:"${name}"`, ...INFO,
      });
      add(pages.filter(p => titleIsProduct(p.title, name)).sort((a, b) => a.title.length - b.title.length).map(toPhoto));
    } catch { failed = true; }
  }
  // Nothing because of the connection isn't "there are none".
  if (!photos.length && failed) throw new Error("photos: no answer");
  return photos;
}

const found = new Map<string, Promise<ProductPhoto[]>>();

/** None of its pictures could be shown: the next time, look again. */
export function forgetPhotos(names: Record<string, string> | null | undefined) {
  if (names?.en) found.delete(names.en.toLowerCase());
}

export function productPhotos(names: Record<string, string> | null | undefined): Promise<ProductPhoto[]> {
  // Added as typed, it has at most two names; what someone wrote isn't sent out.
  if (!names?.en || Object.keys(names).length < 3) return Promise.resolve([]);
  const key = names.en.toLowerCase();
  let answer = found.get(key);
  if (!answer) {
    answer = search(names);
    found.set(key, answer);
    answer.catch(() => found.delete(key)); // the next time asks again
  }
  return answer;
}
