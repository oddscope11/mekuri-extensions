// server.elscione.com — h5ai EPUB light novel library (Japanese LNs, TMW eBook Collection, English LNs).
// Polite by design: 1 API req/s, 2 cover req/s, directory listings cached 30 min in mk.memo.
const BASE = "https://server.elscione.com";
const PAGE_SIZE = 24;
const LIST_TTL = 30 * 60 * 1000;
const SERIES_TTL = 10 * 60 * 1000;

const JP_LN = {
  href: "/%E3%83%A9%E3%82%A4%E3%83%88%E3%83%8E%E3%83%99%E3%83%AB%20-%20Officially%20Untranslated%20Light%20Novels/%E3%83%A9%E3%82%A4%E3%83%88%E3%83%8E%E3%83%99%E3%83%AB/",
  label: "ライトノベル (JP)",
  lang: "ja",
};
const TMW = {
  href: "/TMW%20eBook%20Collection/",
  label: "TMW eBook Collection (JP)",
  lang: "ja",
};
const EN_LN = {
  href: "/Officially%20Translated%20Light%20Novels/",
  label: "Officially Translated (EN)",
  lang: "en",
};

function h5aiPost(href) {
  return mk.http.fetch(BASE + "/?", {
    method: "POST",
    headers: {
      "Content-Type": "application/json;charset=UTF-8",
      "Accept": "*/*",
      "Origin": BASE,
      "Referer": BASE + "/",
    },
    body: JSON.stringify({ action: "get", items: { href, what: 1 } }),
    cache: false,
  });
}

function h5aiList(href, ttl) {
  const key = "dir:" + href;
  const cached = mk.memo.get(key);
  if (cached) return cached;
  let res = h5aiPost(href);
  if (res.status === 403) {
    // Refresh Elscione's 6-hour download_token / PHPSESSID session cookie via a normal GET /, then retry once.
    mk.http.fetch(BASE + "/", { cache: false });
    res = h5aiPost(href);
  }
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = JSON.parse(res.body);
  const raw = Array.isArray(data.items) ? data.items : [];
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i];
    if (!it || typeof it.href !== "string") continue;
    if (!it.href.startsWith(href) || it.href === href) continue;
    // Only direct children of href
    const rest = it.href.slice(href.length);
    const trimmed = rest.endsWith("/") ? rest.slice(0, -1) : rest;
    if (!trimmed || trimmed.indexOf("/") >= 0) continue;
    out.push({
      href: it.href,
      dir: it.href.endsWith("/"),
      name: mk.util.urlDecode(trimmed),
      time: it.time || 0,
      size: it.size || 0,
    });
  }
  mk.memo.set(key, out, ttl);
  return out;
}

function coverUrl(href) {
  return BASE + "/_h5ai/public/cover.php?href=" + mk.util.urlEncode(href) + "&size=preview";
}

function seriesList(col) {
  const key = "col:" + col.href;
  const cached = mk.memo.get(key);
  if (cached) return cached;
  const items = h5aiList(col.href, LIST_TTL);
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.dir) continue;
    if (it.name.startsWith("!") || it.name.startsWith(".")) continue;
    if (/^\(NSFW\)/i.test(it.name)) continue;
    out.push({
      key: it.href,
      title: it.name,
      norm: mk.util.normalizeJa(it.name),
      time: it.time,
      lang: col.lang,
    });
  }
  mk.memo.set(key, out, LIST_TTL);
  return out;
}

function paginate(list, page) {
  const p = Math.max(1, page | 0);
  const start = (p - 1) * PAGE_SIZE;
  const slice = list.slice(start, start + PAGE_SIZE);
  return {
    items: slice.map(it => ({ key: it.key, title: it.title, cover: coverUrl(it.key) })),
    hasMore: start + PAGE_SIZE < list.length,
  };
}

function langOf(href) {
  if (href.startsWith(EN_LN.href)) return "en";
  return "ja";
}

function collectionOf(href) {
  if (href.startsWith(EN_LN.href)) return EN_LN.label;
  if (href.startsWith(TMW.href)) return TMW.label;
  if (href.startsWith("/%E3%83%A9%E3%82%A4%E3%83%88%E3%83%8E%E3%83%99%E3%83%AB")) return JP_LN.label;
  return "Elscione";
}

function naturalCmp(a, b) {
  const sa = mk.util.normalizeJa(a);
  const sb = mk.util.normalizeJa(b);
  let i = 0, j = 0;
  while (i < sa.length && j < sb.length) {
    const da = sa.charCodeAt(i) >= 48 && sa.charCodeAt(i) <= 57;
    const db = sb.charCodeAt(j) >= 48 && sb.charCodeAt(j) <= 57;
    if (da && db) {
      let ei = i; while (ei < sa.length && sa.charCodeAt(ei) >= 48 && sa.charCodeAt(ei) <= 57) ei++;
      let ej = j; while (ej < sb.length && sb.charCodeAt(ej) >= 48 && sb.charCodeAt(ej) <= 57) ej++;
      const na = parseInt(sa.slice(i, ei), 10);
      const nb = parseInt(sb.slice(j, ej), 10);
      if (na !== nb) return na - nb;
      i = ei; j = ej;
    } else {
      if (sa[i] !== sb[j]) return sa[i] < sb[j] ? -1 : 1;
      i++; j++;
    }
  }
  return sa.length - sb.length;
}

function collectEpubs(href, prefix, depth, out) {
  const items = h5aiList(href, SERIES_TTL);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.dir) {
      if (depth < 1 && !it.name.startsWith(".")) {
        collectEpubs(it.href, prefix + it.name + " / ", depth + 1, out);
      }
      continue;
    }
    if (/\.epub$/i.test(it.name)) {
      out.push({
        key: it.href,
        title: prefix + it.name.replace(/\.epub$/i, ""),
        time: it.time,
        size: it.size,
      });
    }
  }
}

function titleFromPath(href) {
  const clean = href.endsWith("/") ? href.slice(0, -1) : href;
  const seg = clean.slice(clean.lastIndexOf("/") + 1);
  return mk.util.urlDecode(seg).replace(/\.epub$/i, "");
}

export default {
  api: 1,
  version: 3,
  id: "elscione",
  name: "Elscione",
  lang: "all",
  kind: "text",
  nsfw: false,
  hosts: ["server.elscione.com", "server.elsci.one"],
  limits: { api: 1, image: 2 },
  container: true,

  popular(page) {
    // 1 polite request cached 30 min: Japanese light novels, newest first.
    const list = seriesList(JP_LN).slice().sort((a, b) => b.time - a.time);
    return paginate(list, page);
  },

  latest(page) {
    // 2 polite requests cached 30 min: JP + EN light novels merged by upload date.
    const merged = seriesList(JP_LN).concat(seriesList(EN_LN));
    merged.sort((a, b) => b.time - a.time);
    return paginate(merged, page);
  },

  search(query, page) {
    const q = mk.util.normalizeJa((query || "").trim());
    if (!q) return this.popular(page);
    const terms = q.split(/\s+/).filter(Boolean);
    const all = seriesList(JP_LN).concat(seriesList(EN_LN), seriesList(TMW));
    const hits = [];
    for (let i = 0; i < all.length; i++) {
      const it = all[i];
      let ok = true;
      for (let t = 0; t < terms.length; t++) {
        if (it.norm.indexOf(terms[t]) < 0) { ok = false; break; }
      }
      if (ok) hits.push(it);
    }
    hits.sort((a, b) => b.time - a.time);
    return paginate(hits, page);
  },

  manga(key) {
    const isFile = /\.epub$/i.test(key);
    const title = titleFromPath(key);
    const lang = langOf(key);
    const files = [];
    if (isFile) {
      files.push({ key, title, time: 0, size: 0 });
    } else {
      const href = key.endsWith("/") ? key : key + "/";
      collectEpubs(href, "", 0, files);
      files.sort((a, b) => naturalCmp(a.title, b.title));
    }
    const releases = files.map(f => ({
      key: f.key,
      title: f.title,
      number: -1,
      group: "",
      lang,
      date: f.time || 0,
      pages: 0,
      score: 0,
      kind: "text",
    }));
    const facts = [
      ["Collection", collectionOf(key)],
      ["Format", "EPUB"],
      ["Volumes", String(releases.length)],
    ];
    return {
      key,
      title,
      cover: coverUrl(key),
      description: "",
      facts,
      releases,
    };
  },

  follow(url) {
    const path = mk.util.pathOf(url);
    if (!path || path === "/" || path.startsWith("/_h5ai")) return null;
    return this.manga(path);
  },

  open(release, { cachedOnly }) {
    const cacheKey = "epub_" + mk.crypto.sha256(release);
    let file = mk.file.existing(cacheKey);
    if (!file) {
      if (cachedOnly) return null;
      try {
        file = mk.file.download(cacheKey, BASE + release, { image: false });
      } catch (e) {
        if (!String(e).includes("403")) throw e;
        mk.http.fetch(BASE + "/", { cache: false });
        file = mk.file.download(cacheKey, BASE + release, { image: false });
      }
    }
    return { type: "file", file, format: "epub" };
  },
};
