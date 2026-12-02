// pdftoshokan.com — XOR-obfuscated listings with decoy traps, decoy token digits, rotating AES viewer URL,
// and custom AVIF / header-stripped PDF volumes handled purely via generic mk.file primitives.
const BASE = "https://pdftoshokan.com";
const SEARCH_PAGE_SIZE = 40;
const MAX_AVIF_PAGES = 2000;
const FALLBACK_AES_KEY = "3a8db91e0f2c56de4b7fca3901825d6f";
const AVIF_MAGIC = "CUSTOM_AVIF_PDF\n";
// %PDF-1.4\n%\xe2\xe3\xcf\xd3\n
const PDF_14_HEADER_B64 = "JVBERi0xLjQKJcLjz9MK";

const MANGA_URL_RE = /^https?:\/\/(?:www\.)?pdftoshokan\.com\/manga\/(\d+)\/?$/;
const HES_KEY_RE = /["']?key["']?\s*:\s*["']([^"']+)["']/;
const HES_ATTR_RE = /["']?randAttr["']?\s*:\s*["']([^"']+)["']/;
const HES_TRAP_RE = /["']?trapClass["']?\s*:\s*["']([^"']+)["']/;
const CSS_BLOCK_RE = /([^{}]+)\{([^}]*)\}/g;
const CSS_BG_RE = /([a-zA-Z][a-zA-Z0-9_-]*)\s*\{[^}]*background-image\s*:\s*url\(\s*["']?(https?:\/\/[^"')]+)["']?\s*\)/g;
const CSS_HIDE_RE = /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$)|font-size\s*:\s*0(?:\D|$)|width\s*:\s*0(?:\D|$)|height\s*:\s*0(?:\D|$)|clip\s*:)/i;
const CLASS_RE = /\.([a-zA-Z0-9_-]+)/g;
const SCRIPT_MANGA_RE = /\/manga\/(\d+)/g;
const SCRIPT_QS_CLASS_RE = /querySelector(?:All)?\(\s*['"][^'"]*\.([a-zA-Z0-9_-]+)/g;
const DECOY_QS_RE = /querySelector(?:All)?\(\s*['"]([^'"]+)['"]\s*\)/;
const VIEWER_RE = /(\/[^"'\s<>]*?\/viewer\.html)\?file=([^"'&\s<>]+)/;
const AES_KEY_RE = /var\s+\w+\s*=\s*['"]([0-9a-fA-F]{32})['"]/;
const SYNTH_HEADER_RE = /^(\d+)\r?\n4 0 obj\b/;

function getTraps() {
  return new Set(mk.memo.get("traps") || []);
}

function addTraps(paths) {
  if (!paths.length) return;
  const set = getTraps();
  let changed = false;
  for (const p of paths) {
    if (!set.has(p)) { set.add(p); changed = true; }
  }
  if (changed) mk.memo.set("traps", Array.from(set));
}

function xorDecode(hex, key) {
  if (hex.length < 2 || hex.length % 2 !== 0 || !key) return null;
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    const b = parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(b)) return null;
    out += String.fromCharCode(b ^ key.charCodeAt((i / 2) % key.length));
  }
  return out;
}

function extractJsonObject(src, fromIndex) {
  const open = src.indexOf("{", fromIndex);
  if (open < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (esc) { esc = false; continue; }
    if (c === "\\" && inStr) { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(src.slice(open, i + 1)); } catch (_) { return null; }
      }
    }
  }
  return null;
}

function imgSrc(el) {
  const ds = el.absUrl("data-src");
  if (ds.startsWith("http")) return ds;
  const s = el.absUrl("src");
  return s.startsWith("http") ? s : "";
}

function parseListing(doc) {
  let key = "", randAttr = "";
  const trapClasses = new Set();
  const trapPaths = new Set();

  for (const sc of doc.select("script")) {
    const s = sc.data();
    const idx = s.indexOf("HES_CONFIG");
    if (idx >= 0) {
      const obj = extractJsonObject(s, idx);
      if (obj) {
        if (obj.key) key = obj.key;
        if (obj.randAttr) randAttr = obj.randAttr;
        if (obj.trapClass) trapClasses.add(obj.trapClass);
      } else {
        const km = HES_KEY_RE.exec(s); if (km) key = km[1];
        const am = HES_ATTR_RE.exec(s); if (am) randAttr = am[1];
        const tm = HES_TRAP_RE.exec(s); if (tm) trapClasses.add(tm[1]);
      }
    }
    let m;
    SCRIPT_MANGA_RE.lastIndex = 0;
    let hadManga = false;
    while ((m = SCRIPT_MANGA_RE.exec(s)) !== null) {
      hadManga = true;
      trapPaths.add(`/manga/${m[1]}`);
    }
    if (hadManga && idx < 0) {
      SCRIPT_QS_CLASS_RE.lastIndex = 0;
      while ((m = SCRIPT_QS_CLASS_RE.exec(s)) !== null) trapClasses.add(m[1]);
    }
  }
  addTraps(Array.from(trapPaths));

  const tagCovers = Object.create(null);
  for (const st of doc.select("style")) {
    const css = st.data();
    let m;
    CSS_BLOCK_RE.lastIndex = 0;
    while ((m = CSS_BLOCK_RE.exec(css)) !== null) {
      if (!CSS_HIDE_RE.test(m[2])) continue;
      let cm;
      CLASS_RE.lastIndex = 0;
      while ((cm = CLASS_RE.exec(m[1])) !== null) trapClasses.add(cm[1]);
    }
    CSS_BG_RE.lastIndex = 0;
    while ((m = CSS_BG_RE.exec(css)) !== null) {
      tagCovers[m[1].toLowerCase()] = m[2];
    }
  }

  const items = [];
  for (const el of doc.select("article")) {
    if (el.classes().some(c => trapClasses.has(c))) continue;
    if (CSS_HIDE_RE.test(el.attr("style"))) continue;
    const link = randAttr
      ? el.selectFirst(`h3.entry-title a[${randAttr}], a[${randAttr}], h3.entry-title a[href]`)
      : el.selectFirst("h3.entry-title a[href]");
    if (!link) continue;

    const resolved = (randAttr && link.hasAttr(randAttr) && key)
      ? xorDecode(link.attr(randAttr), key)
      : link.absUrl("href");
    if (!resolved) continue;

    const mm = MANGA_URL_RE.exec(resolved);
    if (!mm) continue;
    const path = `/manga/${mm[1]}`;
    if (trapPaths.has(path)) continue;

    const title = link.text().trim() || el.selectFirst("h3.entry-title")?.text().trim() || "";
    if (!title) continue;
    const img = el.selectFirst(".entry-content img, img");
    let cover = img ? imgSrc(img) : "";
    if (!cover) {
      const bgEl = el.selectFirst(".entry-content p > *");
      if (bgEl) cover = tagCovers[bgEl.tagName().toLowerCase()] || "";
    }
    items.push({ key: path, title, cover });
  }
  const hasMore = doc.selectFirst("nav.pagination a.next, a.next.page-numbers") !== null;
  return { items, hasMore };
}

function extractDecoyDigits(doc) {
  for (const sc of doc.select("script")) {
    const s = sc.data();
    if (!s.includes("RE9NQ29udGVudExvYWRlZA==")) continue;
    const m = DECOY_QS_RE.exec(s);
    if (!m) return "";
    return doc.select(m[1]).map(e => e.text()).join("").replace(/\D+/g, "");
  }
  return "";
}

function parseVolumeOptions(doc, baseUrl) {
  const decoyDigits = extractDecoyDigits(doc);
  const raw = [];
  const counts = Object.create(null);
  let idx = 0;

  for (const opt of doc.select("#selector option")) {
    const val = opt.attr("value").trim();
    const ti = val.indexOf("token=");
    if (ti < 0) continue;
    const d = parseInt(decoyDigits[idx] || "", 10);
    const decoyLen = (!Number.isNaN(d) && d > 0) ? d : 3;
    idx++;
    const clean = (ti + 6 + decoyLen <= val.length)
      ? val.slice(0, ti + 6) + val.slice(ti + 6 + decoyLen)
      : val;
    const resolved = mk.util.resolveUrl(baseUrl, clean);
    const decodePath = mk.util.pathOf(resolved);
    const title = opt.text().trim() || `Volume ${idx}`;
    raw.push({ title, decodePath });
    counts[title] = (counts[title] || 0) + 1;
  }

  const seen = Object.create(null);
  return raw.map(o => {
    let tag = o.title;
    if (counts[o.title] > 1) {
      seen[o.title] = (seen[o.title] || 0) + 1;
      tag = `${o.title}#${seen[o.title]}`;
    }
    return { tag, title: o.title, decodePath: o.decodePath };
  });
}

function searchIndex() {
  const cached = mk.memo.get("searchIndex");
  if (cached) return cached;
  const entries = [];
  for (let n = 1; n <= 20; n++) {
    const r = mk.http.fetch(`${BASE}/search${n}.txt`, { cache: true });
    if (!r.ok) {
      if (n > 1 && (r.status === 404 || r.status === 410)) break;
      throw new Error(`HTTP ${r.status} fetching search${n}.txt`);
    }
    for (const line of r.body.split(/\r?\n/)) {
      const p1 = line.indexOf(":::");
      if (p1 <= 0) continue;
      const p2 = line.indexOf(":::", p1 + 3);
      const title = line.slice(0, p1).trim();
      const id = (p2 > p1 ? line.slice(p1 + 3, p2) : line.slice(p1 + 3)).trim();
      if (!title || !/^\d+$/.test(id)) continue;
      entries.push([id, title, mk.util.normalizeJa(title)]);
    }
  }
  mk.memo.set("searchIndex", entries, 30 * 60_000);
  return entries;
}

function navHeaders(referer, cookies) {
  const h = {
    Referer: referer,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "same-origin",
  };
  const pairs = Object.keys(cookies).map(k => `${k}=${cookies[k]}`);
  if (pairs.length) h.Cookie = pairs.join("; ");
  return h;
}

function parseAvifSlices(f, startPos) {
  let pos = startPos;
  const n = f.readU32BE(pos);
  pos += 4;
  if (n < 1 || n > MAX_AVIF_PAGES) throw new Error(`invalid AVIF container page count: ${n}`);
  const slices = [];
  for (let i = 0; i < n; i++) {
    const len = f.readU32BE(pos + 8);
    pos += 12;
    if (len <= 0 || pos + len > f.size) throw new Error(`corrupt AVIF container entry ${i}`);
    slices.push([pos, len]);
    pos += len;
  }
  return { type: "slices", file: f, slices };
}

function openVolumeFile(f) {
  const head = f.readAscii(0, 64);
  if (head.startsWith(AVIF_MAGIC)) {
    return parseAvifSlices(f, AVIF_MAGIC.length);
  }
  if (head.startsWith("%PDF-")) {
    return { type: "file", file: f, format: "pdf" };
  }
  if (head.startsWith("1 0 obj")) {
    const fixed = f.patch(0, PDF_14_HEADER_B64, { base64: true });
    return { type: "file", file: fixed, format: "pdf" };
  }
  const synth = SYNTH_HEADER_RE.exec(head);
  if (synth) {
    const n = parseInt(synth[1], 10);
    const nl = head.indexOf("\n");
    const kids = [];
    for (let i = 0; i < n; i++) kids.push(`${4 + i * 3} 0 R`);
    const prefix =
      `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n` +
      `2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${n} >>\nendobj\n`;
    const fixed = f.patch(nl + 1, prefix);
    return { type: "file", file: fixed, format: "pdf" };
  }
  // Headerless AVIF container: u32 pageCount, u32 w, u32 h, u32 len, then ISO BMFF ("....ftyp") frame.
  if (f.size > 28 && f.readAscii(20, 4) === "ftyp") {
    return parseAvifSlices(f, 0);
  }
  throw new Error("unrecognized volume payload");
}

export default {
  api: 1,
  version: 3,
  id: "pdftoshokan",
  name: "PDFToshokan",
  lang: "ja",
  hosts: ["pdftoshokan.com"],
  limits: { api: 4, image: 4 },
  container: true,

  popular(page) {
    if (page > 1) return { items: [], hasMore: false };
    return parseListing(mk.http.html(`${BASE}/popular`));
  },

  latest(page) {
    const url = page <= 1 ? `${BASE}/` : `${BASE}/page/${page}`;
    return parseListing(mk.http.html(url));
  },

  search(query, page) {
    const terms = mk.util.normalizeJa(query).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return { items: [], hasMore: false };
    const first = terms[0];
    const matches = searchIndex().filter(e => terms.every(t => e[2].includes(t)));
    matches.sort((a, b) => {
      const sa = a[2].startsWith(first) ? 0 : 1;
      const sb = b[2].startsWith(first) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      if (a[1].length !== b[1].length) return a[1].length - b[1].length;
      return a[1].localeCompare(b[1]);
    });
    const from = (page - 1) * SEARCH_PAGE_SIZE;
    if (from >= matches.length) return { items: [], hasMore: false };
    const to = Math.min(from + SEARCH_PAGE_SIZE, matches.length);
    const items = matches.slice(from, to).map(e => ({ key: `/manga/${e[0]}`, title: e[1], cover: "" }));
    return { items, hasMore: to < matches.length };
  },

  follow(url) {
    const s = mk.util.segments(mk.util.pathOf(url));
    if (s[0] !== "manga" || !s[1] || !/^\d+$/.test(s[1])) return null;
    return this.manga(`/manga/${s[1]}`);
  },

  manga(key) {
    if (getTraps().has(key)) throw new Error(`Blocked trap entry: ${key}`);
    const url = `${BASE}${key}`;
    const doc = mk.http.html(url, { cache: false });
    const title = doc.selectFirst("h1.entry-title, article h1, h1")?.text().trim() || "";
    const coverEl = doc.selectFirst("article .entry-content img, article img, img.wp-post-image");
    const cover = coverEl ? imgSrc(coverEl) : "";
    const facts = [];
    const meta = doc.selectFirst(".entry-meta")?.text().trim() || "";
    if (meta) facts.push(["Volumes", meta]);
    const tags = Array.from(new Set(doc.select(".cat-links a, .tags-links a").map(a => a.text().trim()).filter(Boolean)));
    if (tags.length) facts.push(["Tags", tags.join(", ")]);

    const releases = parseVolumeOptions(doc, url).map((opt, idx) => ({
      key: `${key}#${opt.tag}`,
      title: opt.title,
      number: idx + 1,
      lang: "ja",
    }));
    return { key, title, cover, description: "", facts, releases };
  },

  open(release, opts) {
    const cachedOnly = !!(opts && opts.cachedOnly);
    let f = mk.file.existing(release);
    if (!f) {
      if (cachedOnly) return null;
      const sep = release.indexOf("#");
      const mangaPath = sep > 0 ? release.slice(0, sep) : "/";
      const volTag = sep > 0 ? release.slice(sep + 1) : release;
      if (getTraps().has(mangaPath)) throw new Error(`Blocked trap entry: ${mangaPath}`);

      let decodePath;
      if (volTag.startsWith("/decode.php")) {
        decodePath = volTag;
      } else {
        const mangaUrl = `${BASE}${mangaPath}`;
        const doc = mk.http.html(mangaUrl, { cache: false });
        const list = parseVolumeOptions(doc, mangaUrl);
        const found = list.find(o => o.tag === volTag) || list[(parseInt(volTag, 10) || 0) - 1];
        if (!found) throw new Error(`volume ${volTag} not found on ${mangaPath}`);
        decodePath = found.decodePath;
      }
      const decodeUrl = `${BASE}${decodePath}`;
      const r1 = mk.http.fetch(decodeUrl, { cache: false, headers: navHeaders(`${BASE}${mangaPath}`, {}) });
      if (!r1.ok) throw new Error(`HTTP ${r1.status} on decode.php`);
      const vm = VIEWER_RE.exec(r1.body);
      if (!vm) throw new Error("viewer URL not found in decode response");

      const encParam = mk.util.urlDecode(vm[2]);
      const viewerUrl = `${BASE}${vm[1]}?file=${mk.util.urlEncode(encParam)}`;
      const cookies = Object.assign({}, r1.cookies);
      const r2 = mk.http.fetch(viewerUrl, { cache: false, headers: navHeaders(decodeUrl, cookies) });
      if (!r2.ok) throw new Error(`HTTP ${r2.status} on viewer.html`);
      Object.assign(cookies, r2.cookies);

      const km = AES_KEY_RE.exec(r2.body);
      const aesKey = km ? km[1] : FALLBACK_AES_KEY;
      const pdfUrl = mk.crypto.aesDecrypt(encParam, aesKey, { keyCharset: "latin1" }).trim();
      if (!pdfUrl.startsWith("https://")) throw new Error("unexpected decrypted PDF URL");

      const cdnHeaders = {
        Accept: "*/*",
        "Accept-Language": "en-US,en;q=0.9",
        Origin: BASE,
        Referer: `${BASE}/`,
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-site",
      };
      const cPairs = Object.keys(cookies).map(k => `${k}=${cookies[k]}`);
      if (cPairs.length) cdnHeaders.Cookie = cPairs.join("; ");

      f = mk.file.download(release, pdfUrl, { headers: cdnHeaders, image: true });
    }
    return openVolumeFile(f);
  },
};
