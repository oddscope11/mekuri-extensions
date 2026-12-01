// dynasty-scans.com — homepage HTML for Popular, JSON API for Latest/details/pages, HTML for Search.
const BASE = "https://dynasty-scans.com";
const CHAPTER_PAGE_LIMIT = 2;
const MANGA_TYPES = { Series: "series", Anthology: "anthologies", Doujin: "doujins", Issue: "issues" };
const MANGA_DIRS = new Set(Object.values(MANGA_TYPES));
const CHAPTER_SLUG_RE = /(.*?)_(ch[0-9_]+|volume_[0-9_\w]+)/;
const CAPTION_STRIP_RE = /\s+(?:ch\d[\d._]*|volume\s+\d+).*$/i;

function absUrl(path) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return BASE + (path.startsWith("/") ? path : "/" + path);
}

function splitPath(path) {
  const parts = path.split("?")[0].replace(/^\/+|\/+$/g, "").split("/");
  return parts.length >= 2 && parts[0] && parts[1] ? [parts[0], parts[1]] : null;
}

function resolveEntryPath(dir, slug) {
  if (dir !== "chapters") return [dir, slug];
  const m = CHAPTER_SLUG_RE.exec(slug);
  return m ? ["series", m[1]] : [dir, slug];
}

function permalinkToTitle(slug) {
  return slug.split("_").map(w => w ? w[0].toUpperCase() + w.slice(1) : "").join(" ");
}

function decodeUnicode(s) {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function chapterManga(key, o) {
  const urls = (o.pages || []).map(p => p.url).filter(Boolean).map(absUrl);
  mk.memo.set(`pages:${key}`, urls, 10 * 60_000);
  const authors = new Set(), genres = new Set(), scanlators = new Set();
  const others = Object.create(null);
  for (const t of o.tags || []) {
    if (!t.name) continue;
    if (t.type === "Author") authors.add(t.name);
    else if (t.type === "General") genres.add(t.name);
    else if (t.type === "Scanlator") scanlators.add(t.name);
    else if (t.type) (others[t.type] ||= new Set()).add(t.name);
  }
  const facts = [];
  if (authors.size) facts.push(["Author", Array.from(authors).join(", ")]);
  facts.push(["Type", "Chapter"]);
  if (genres.size) facts.push(["Tags", Array.from(genres).join(", ")]);
  for (const [k, s] of Object.entries(others)) facts.push([k, Array.from(s).join(", ")]);
  if (o.released_on) facts.push(["Released", o.released_on]);
  facts.push(["Dynasty Scans", BASE + key]);

  return {
    key,
    title: o.title || "",
    cover: urls[0] || "",
    description: "",
    facts,
    releases: [{
      key,
      title: urls.length ? `${urls.length} pages` : "Chapter",
      number: -1,
      group: Array.from(scanlators).join(", "),
      lang: "en",
      date: o.released_on ? mk.util.parseDate(o.released_on, "yyyy-MM-dd") : 0,
      pages: urls.length,
    }],
  };
}

function collectionManga(key, o) {
  const type = o.type || "";
  const taggings = [...(o.taggings || [])];
  const totalPages = o.total_pages || 1;
  for (let p = 2; p <= totalPages && p <= CHAPTER_PAGE_LIMIT; p++) {
    const next = mk.http.json(`${BASE}${key}.json?page=${p}`, { cache: false });
    taggings.push(...(next.taggings || []));
  }

  const authors = new Set(), genres = new Set(), status = new Set();
  const others = Object.create(null);
  for (const t of o.tags || []) {
    if (!t.name) continue;
    if (t.type === "Author") authors.add(t.name);
    else if (t.type === "General") genres.add(t.name);
    else if (t.type === "Status") status.add(t.name);
    else if (t.type) (others[t.type] ||= new Set()).add(t.name);
  }

  const releases = [];
  let header = null;
  for (const item of taggings) {
    if (Object.prototype.hasOwnProperty.call(item, "header")) {
      header = item.header || null;
      continue;
    }
    const chAuthors = [], scanlators = [];
    for (const t of item.tags || []) {
      if (!t.name) continue;
      if (t.type === "Author") { authors.add(t.name); chAuthors.push(t.name); }
      else if (t.type === "General") genres.add(t.name);
      else if (t.type === "Scanlator") scanlators.push(t.name);
      else if (t.type && !MANGA_TYPES[t.type]) (others[t.type] ||= new Set()).add(t.name);
    }
    let title = (header ? `${header} ` : "") + (item.title || "");
    if (type !== "Series" && chAuthors.length) title += " by " + chAuthors.join(" and ");
    releases.push({
      key: `/chapters/${item.permalink}`,
      title,
      number: -1,
      group: scanlators.join(", "),
      lang: "en",
      date: item.released_on ? mk.util.parseDate(item.released_on, "yyyy-MM-dd") : 0,
    });
  }

  const facts = [];
  if (authors.size) {
    const list = Array.from(authors);
    facts.push(["Author", list.length > 15 ? list.slice(0, 15).join(", ") + "…" : list.join(", ")]);
  }
  if (status.size) facts.push(["Status", Array.from(status).join(", ")]);
  if (type) facts.push(["Type", type]);
  if (genres.size) facts.push(["Tags", Array.from(genres).join(", ")]);
  for (const [k, s] of Object.entries(others)) facts.push([k, Array.from(s).join(", ")]);
  const aliases = (o.aliases || []).filter(Boolean);
  if (aliases.length) facts.push(["Also known as", aliases.join("\n")]);
  if (totalPages > CHAPTER_PAGE_LIMIT) facts.push(["Note", `Showing first ${CHAPTER_PAGE_LIMIT} of ${totalPages} pages`]);
  facts.push(["Dynasty Scans", BASE + key]);

  const description = o.description && o.description.trim()
    ? mk.html(decodeUnicode(o.description), BASE, { fragment: true }).wholeText().trim()
    : "";
  return { key, title: o.name || "", cover: absUrl(o.cover), description, facts, releases };
}

export default {
  api: 1,
  version: 1,
  id: "dynasty",
  name: "Dynasty Scans",
  lang: "en",
  hosts: ["dynasty-scans.com"],
  limits: { api: 1, image: 4 },

  popular(page) {
    if (page > 1) return { items: [], hasMore: false };
    const doc = mk.http.html(BASE, { cache: false });
    const entries = new Map();
    for (const a of doc.select("h4:contains(Most Popular of Past 7 Days) ~ ul.cover-list a.thumbnail")) {
      const sp = splitPath(mk.util.pathOf(a.absUrl("href")));
      if (!sp) continue;
      const [dir, slug] = sp;
      const [rDir, rSlug] = resolveEntryPath(dir, slug);
      const key = `/${rDir}/${rSlug}`;
      if (entries.has(key)) continue;
      const caption = a.selectFirst(".caption b")?.text().trim() || "";
      let title;
      if (rDir !== dir) title = caption.replace(CAPTION_STRIP_RE, "").trim() || permalinkToTitle(rSlug);
      else title = caption || permalinkToTitle(rSlug);
      entries.set(key, { key, title, cover: a.selectFirst("img")?.absUrl("src") || "" });
    }
    return { items: Array.from(entries.values()), hasMore: false };
  },

  latest(page) {
    const o = mk.http.json(`${BASE}/chapters/added.json?page=${page}`, { cache: false });
    const entries = new Map();
    for (const ch of o.chapters || []) {
      let isSeries = false;
      for (const tag of ch.tags || []) {
        const dir = MANGA_TYPES[tag.type];
        if (!dir) continue;
        const key = `/${dir}/${tag.permalink}`;
        if (!entries.has(key)) entries.set(key, { key, title: tag.name || "", cover: "" });
        if (tag.type === "Series") isSeries = true;
      }
      if (!isSeries) {
        const key = `/chapters/${ch.permalink}`;
        if (!entries.has(key)) entries.set(key, { key, title: ch.title || "", cover: "" });
      }
    }
    return { items: Array.from(entries.values()), hasMore: (o.current_page || 0) < (o.total_pages || 0) };
  },

  search(query, page) {
    const q = query.trim();
    const sort = q ? "" : "released_on";
    const classes = "classes%5B%5D=Series&classes%5B%5D=Chapter&classes%5B%5D=Anthology&classes%5B%5D=Doujin&classes%5B%5D=Issue";
    const url = `${BASE}/search?q=${mk.util.urlEncode(q)}&sort=${sort}&${classes}` + (page > 1 ? `&page=${page}` : "");
    const doc = mk.http.html(url, { cache: false });
    const entries = new Map();
    const sel = ".chapter-list a.name[href~=/(series|anthologies|chapters|doujins|issues)/], .chapter-list .doujin_tags a[href~=/doujins/]";
    for (const a of doc.select(sel)) {
      const sp = splitPath(mk.util.pathOf(a.absUrl("href")));
      if (!sp) continue;
      const [dir, slug] = sp;
      const [rDir, rSlug] = resolveEntryPath(dir, slug);
      const key = `/${rDir}/${rSlug}`;
      if (entries.has(key)) continue;
      const raw = a.ownText().trim();
      let title;
      if (rDir !== dir) title = raw.replace(CAPTION_STRIP_RE, "").trim() || permalinkToTitle(rSlug);
      else title = raw || permalinkToTitle(rSlug);
      entries.set(key, { key, title, cover: "" });
    }
    return { items: Array.from(entries.values()), hasMore: doc.selectFirst(".pagination [rel=next]") !== null };
  },

  cover(key, existing) {
    if (existing) return existing;
    const o = mk.http.json(`${BASE}${key}.json`);
    const path = key.startsWith("/chapters/") ? (o.pages?.[0]?.url || "") : (o.cover || "");
    if (!path) throw new Error("no cover");
    return absUrl(path);
  },

  follow(url) {
    const sp = splitPath(mk.util.pathOf(url));
    if (!sp) return null;
    const [dir, slug] = sp;
    if (dir !== "chapters" && !MANGA_DIRS.has(dir)) return null;
    const [d, s] = resolveEntryPath(dir, slug);
    try { return this.manga(`/${d}/${s}`); }
    catch (e) {
      if (d === dir) throw e;
      return this.manga(`/chapters/${slug}`);
    }
  },

  manga(key) {
    const o = mk.http.json(`${BASE}${key}.json`, { cache: false });
    return key.startsWith("/chapters/") ? chapterManga(key, o) : collectionManga(key, o);
  },

  open(release) {
    let urls = mk.memo.get(`pages:${release}`);
    if (!urls) {
      const o = mk.http.json(`${BASE}${release}.json`);
      urls = (o.pages || []).map(p => p.url).filter(Boolean).map(absUrl);
    }
    return { type: "images", urls };
  },
};
