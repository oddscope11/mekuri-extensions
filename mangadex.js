// mangadex.org (all languages) — v5 JSON API + MD@Home.
const BASE = "https://mangadex.org";
const API = "https://api.mangadex.org";
const CDN = "https://uploads.mangadex.org";
const HEADERS = { "User-Agent": "Mekuri/1.0" };
const MANGA_LIMIT = 20;
const LATEST_LIMIT = 100;
const FEED_LIMIT = 500;
const AT_HOME_TTL = 5 * 60_000;
const RATINGS = "contentRating%5B%5D=safe&contentRating%5B%5D=suggestive";
const ALL_RATINGS = `${RATINGS}&contentRating%5B%5D=erotica&contentRating%5B%5D=pornographic`;
const LEGACY_NO_GROUP = "00e03853-1b96-4f41-9542-c71b8692033b";
const EXCLUDED_GROUPS = [
  "5fed0576-8b94-4f9a-b6a7-08eecd69800d", // Azuki
  "06a9fecb-b608-4f19-b93c-7caab06b7f44", // Bilibili
  "8d8ecf83-8d42-4f8c-add8-60963f9f28d9", // Comikey
  "caa63201-4a17-4b7f-95ff-ed884a2b7e60", // INKR
  "319c1b10-cbd0-4f55-a46e-c4ee17e65139", // MangaHot
  "4f1de6a2-f0c5-4ac5-bce5-02c7dbb67deb", // MangaPlus
].map(id => `&excludedGroups%5B%5D=${id}`).join("");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LANG_MAP = { zh: "zh-Hans", "zh-hk": "zh-Hant", tl: "fil", "pt-br": "pt-BR", "es-la": "es-419" };

function normLang(code) { return LANG_MAP[code] || code || ""; }
function unescape(s) { return s && s.includes("&") ? mk.html(s, "", { fragment: true }).text() : (s || ""); }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ""; }

function firstLocale(obj, pref) {
  if (!obj) return "";
  if (obj[pref]) return obj[pref];
  for (const k of Object.keys(obj)) if (obj[k]) return obj[k];
  return "";
}

function getJson(url, cache) {
  const r = mk.http.fetch(url, { headers: HEADERS, cache });
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r.body.trim() ? JSON.parse(r.body) : null;
}

function pickTitle(attr) {
  const t = attr.title || {};
  let en = t.en || "";
  if (!en) {
    for (const a of attr.altTitles || []) {
      if (a.en) { en = a.en; break; }
    }
  }
  return unescape(en || firstLocale(t, "en"));
}

function cover(m) {
  const rel = (m.relationships || []).find(r => r.type === "cover_art");
  const file = rel && rel.attributes ? rel.attributes.fileName : "";
  return file ? `${CDN}/covers/${m.id}/${file}.512.jpg` : "";
}

function listed(m) {
  return { key: m.id, title: pickTitle(m.attributes || {}), cover: cover(m) };
}

function parseMangaList(o) {
  if (!o) return { items: [], hasMore: false };
  const items = (o.data || []).map(listed);
  return { items, hasMore: (o.offset || 0) + (o.limit || 0) < (o.total || 0) };
}

function parseRelease(c) {
  const attr = c.attributes;
  if (!attr || attr.isUnavailable) return null;
  const pages = attr.pages || 0;
  const ext = attr.externalUrl || "";
  if (pages === 0 || (ext && pages === 1 && attr.updatedAt !== attr.readableAt)) return null;

  const rels = c.relationships || [];
  let group = rels
    .filter(r => r.type === "scanlation_group" && r.id !== LEGACY_NO_GROUP && r.attributes && r.attributes.name)
    .map(r => r.attributes.name)
    .join(" & ");
  if (!group) {
    const users = rels
      .filter(r => r.type === "user" && r.attributes && r.attributes.username)
      .map(r => r.attributes.username)
      .join(" & ");
    group = users ? `Uploaded by ${users}` : "No Group";
  }

  const parts = [];
  if (attr.volume) parts.push(`Vol.${attr.volume}`);
  if (attr.chapter) parts.push(`Ch.${attr.chapter}`);
  if (attr.title) {
    if (parts.length) parts.push("-");
    parts.push(attr.title);
  }
  const title = unescape(parts.length ? parts.join(" ") : "Oneshot");
  const lang = normLang(attr.translatedLanguage);
  const num = parseFloat(attr.chapter);
  return {
    key: c.id,
    title,
    number: Number.isFinite(num) ? num : -1,
    group,
    lang,
    date: attr.publishAt ? mk.util.parseDate(attr.publishAt) : 0,
    pages,
    score: lang === "en" ? 1 : 0,
  };
}

function details(key, m, chosenTitle) {
  const attr = m.attributes || {};
  const rels = m.relationships || [];
  const facts = [];
  const add = (k, v) => { if (v && String(v).trim()) facts.push([k, String(v).trim()]); };
  const names = (type) => Array.from(new Set(
    rels.filter(r => r.type === type && r.attributes && r.attributes.name).map(r => r.attributes.name)
  )).join(", ");

  add("Author", names("author"));
  add("Artist", names("artist"));
  add("Status", cap(attr.status));
  if (attr.publicationDemographic && attr.publicationDemographic !== "none") add("Demographic", cap(attr.publicationDemographic));
  if (attr.contentRating && attr.contentRating !== "safe") add("Content rating", cap(attr.contentRating));
  if (attr.year > 0) add("Year", attr.year);
  if (attr.originalLanguage) add("Original language", normLang(attr.originalLanguage));
  const last = [attr.lastVolume ? `Vol.${attr.lastVolume}` : "", attr.lastChapter ? `Ch.${attr.lastChapter}` : ""].filter(Boolean).join(" ");
  add("Final chapter", last);

  const tagGroups = Object.create(null);
  for (const t of attr.tags || []) {
    const ta = t.attributes;
    if (!ta || !ta.group) continue;
    const n = firstLocale(ta.name, "en");
    if (n) (tagGroups[ta.group] ||= []).push(n);
  }
  for (const [g, label] of [["genre", "Genres"], ["theme", "Themes"], ["format", "Format"], ["content", "Content"]]) {
    if (tagGroups[g]) add(label, tagGroups[g].sort().join(", "));
  }

  const alts = new Set();
  for (const v of Object.values(attr.title || {})) {
    const u = unescape(v);
    if (u && u !== chosenTitle) alts.add(u);
  }
  for (const a of attr.altTitles || []) {
    for (const v of Object.values(a || {})) {
      const u = unescape(v);
      if (u && u !== chosenTitle) alts.add(u);
    }
  }
  if (alts.size) add("Also known as", Array.from(alts).join("\n"));

  const links = attr.links || {};
  if (links.al) add("AniList", `https://anilist.co/manga/${links.al}`);
  if (links.mal) add("MyAnimeList", `https://myanimelist.net/manga/${links.mal}`);
  if (links.mu) add("MangaUpdates", `https://www.mangaupdates.com/series/${links.mu}`);
  add("MangaDex", `${BASE}/title/${key}`);

  const rawDesc = unescape(firstLocale(attr.description, "en")).split("\n---")[0];
  const description = rawDesc
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/\*+\s*([^*]*)\s*\*+/g, "$1")
    .replace(/_+\s*([^_]*)\s*_+/g, "$1")
    .trim();
  return { description, facts };
}

export default {
  api: 1,
  version: 1,
  id: "mangadex",
  name: "MangaDex",
  lang: "all",
  hosts: ["mangadex.org"],
  limits: { api: 3, image: 4 },

  popular(page) {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10) + "T00:00:00";
    const url = `${API}/manga?order%5BfollowedCount%5D=desc&limit=${MANGA_LIMIT}&offset=${(page - 1) * MANGA_LIMIT}` +
      `&includes%5B%5D=cover_art&${RATINGS}&createdAtSince=${mk.util.urlEncode(since)}`;
    return parseMangaList(getJson(url, true));
  },

  latest(page) {
    const chUrl = `${API}/chapter?offset=${(page - 1) * LATEST_LIMIT}&limit=${LATEST_LIMIT}&order%5BpublishAt%5D=desc` +
      `&includeFutureUpdates=0&includeFuturePublishAt=0&includeEmptyPages=0&${RATINGS}${EXCLUDED_GROUPS}`;
    const ch = getJson(chUrl, false);
    if (!ch) return { items: [], hasMore: false };
    const hasMore = (ch.offset || 0) + (ch.limit || 0) < (ch.total || 0);
    const ids = [];
    const seen = new Set();
    for (const c of ch.data || []) {
      for (const r of c.relationships || []) {
        if (r.type === "manga" && !seen.has(r.id)) { seen.add(r.id); ids.push(r.id); }
      }
    }
    if (!ids.length) return { items: [], hasMore };
    const mangaUrl = `${API}/manga?includes%5B%5D=cover_art&limit=${ids.length}&${RATINGS}&` +
      ids.map(id => `ids%5B%5D=${id}`).join("&");
    const byId = Object.create(null);
    for (const m of (getJson(mangaUrl, false)?.data || [])) byId[m.id] = m;
    return { items: ids.map(id => byId[id]).filter(Boolean).map(listed), hasMore };
  },

  search(query, page) {
    const q = query.trim();
    const idMatch = q.startsWith("id:") ? q.slice(3).trim() : q;
    if (UUID_RE.test(idMatch)) {
      if (page > 1) return { items: [], hasMore: false };
      return parseMangaList(getJson(`${API}/manga?ids%5B%5D=${idMatch}&includes%5B%5D=cover_art&${ALL_RATINGS}`, false));
    }
    const clean = q.replace(/\s+/g, " ");
    const titleParam = clean ? `&title=${mk.util.urlEncode(clean)}` : "";
    const url = `${API}/manga?limit=${MANGA_LIMIT}&offset=${(page - 1) * MANGA_LIMIT}&includes%5B%5D=cover_art&${RATINGS}${titleParam}`;
    return parseMangaList(getJson(url, false));
  },

  follow(url) {
    const s = mk.util.segments(mk.util.pathOf(url));
    const id = s[1];
    if (!id || !UUID_RE.test(id)) return null;
    if (s[0] === "title" || s[0] === "manga") return this.manga(id);
    if (s[0] === "chapter") {
      let c;
      try { c = getJson(`${API}/chapter/${id}`, false)?.data; }
      catch (e) { if (e.status === 404) throw new Error("the chapter was removed from MangaDex"); throw e; }
      const mangaRel = (c?.relationships || []).find(r => r.type === "manga");
      if (!mangaRel) throw new Error("chapter has no manga");
      return this.manga(mangaRel.id);
    }
    return null;
  },

  manga(key) {
    const m = getJson(`${API}/manga/${key}?includes%5B%5D=cover_art&includes%5B%5D=author&includes%5B%5D=artist`, false)?.data;
    if (!m) throw new Error("manga not found");
    const title = pickTitle(m.attributes || {});
    const releases = [];
    let offset = 0;
    while (true) {
      const feedUrl = `${API}/manga/${key}/feed?includes%5B%5D=scanlation_group&includes%5B%5D=user&limit=${FEED_LIMIT}` +
        `&offset=${offset}&order%5Bvolume%5D=asc&order%5Bchapter%5D=asc&includeFuturePublishAt=0` +
        `&includeEmptyPages=0&includeUnavailable=0&${ALL_RATINGS}`;
      const page = getJson(feedUrl, false);
      if (!page) break;
      const data = page.data || [];
      for (const c of data) {
        const r = parseRelease(c);
        if (r) releases.push(r);
      }
      const limit = page.limit || 0;
      const total = page.total || 0;
      offset = (page.offset || 0) + limit;
      if (!data.length || limit <= 0 || offset >= total) break;
    }
    releases.sort((a, b) => (a.number - b.number) || (b.score - a.score) || (a.date - b.date));
    const d = details(key, m, title);
    return { key, title, cover: cover(m), description: d.description, facts: d.facts, releases };
  },

  imageHeaders() { return HEADERS; },

  open(release) {
    const save = mk.prefs.saveData;
    const memoKey = `athome:${release}:${save ? 1 : 0}`;
    let urls = mk.memo.get(memoKey);
    if (!urls) {
      const o = getJson(`${API}/at-home/server/${release}`, false);
      if (!o) throw new Error("no at-home server response");
      const baseUrl = String(o.baseUrl || "").replace(/\/+$/, "");
      const ch = o.chapter || {};
      const useSaver = save && Array.isArray(ch.dataSaver) && ch.dataSaver.length > 0;
      const files = (useSaver ? ch.dataSaver : ch.data) || [];
      const path = useSaver ? `/data-saver/${ch.hash}/` : `/data/${ch.hash}/`;
      urls = files.map(f => `${baseUrl}${path}${f}`);
      mk.memo.set(memoKey, urls, AT_HOME_TTL);
    }
    return { type: "images", urls, headers: HEADERS };
  },
};
