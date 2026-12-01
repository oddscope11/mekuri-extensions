// klz9.com (KL Manga, Japanese raws) — signed JSON API.
const BASE = "https://klz9.com";
const PER_PAGE = 36;
const SECRET = "KL9K40zaSyC9K40vOMLLbEcepIFBhUKXwELqxlwTEF";
const MANGA_LINK = /^\/([^/]+)\.html$/;
const CHAPTER_LINK = /^\/([^/]+)-chapter-(\d+(?:\.\d+)?)\.html$/;

const CREDITS = new Set([
  "https://1.bp.blogspot.com/-ZMyVQcnjYyE/W2cRdXQb15I/AAAAAAACDnk/8X1Hm7wmhz4hLvpIzTNBHQnhuKu05Qb0gCHMYCw/s0/LHScan.png",
  "https://s4.imfaclub.com/images/20190814/Credit_LHScan_5d52edc2409e7.jpg",
  "https://s4.imfaclub.com/images/20200112/5e1ad960d67b2_5e1ad962338c7.jpg",
]);

const HOSTS = {
  "imfaclub.com": "j1.jfimv2.xyz", "s2.imfaclub.com": "j2.jfimv2.xyz", "s4.imfaclub.com": "j4.jfimv2.xyz",
  "ihlv1.xyz": "j1.jfimv2.xyz", "s2.ihlv1.xyz": "j2.jfimv2.xyz", "s4.ihlv1.xyz": "j4.jfimv2.xyz",
  "h1.klimv1.xyz": "j1.jfimv2.xyz", "h2.klimv1.xyz": "j2.jfimv2.xyz", "h4.klimv1.xyz": "j4.jfimv2.xyz",
};

function signedJson(path) {
  const ts = String(Math.floor(Date.now() / 1000));
  return mk.http.json(BASE + path, {
    headers: { "X-Client-Ts": ts, "X-Client-Sig": mk.crypto.sha256(`${ts}.${SECRET}`) },
  });
}

function listed(o) {
  return { key: o.slug, title: o.name || "", cover: o.cover || "" };
}

function paged(path) {
  const o = signedJson(path);
  return { items: (o.items || []).map(listed), hasMore: (o.currentPage || 0) < (o.totalPages || 0) };
}

function rehost(url) {
  const rest = url.includes("://") ? url.split("://")[1] : url;
  const host = rest.split("/")[0];
  return HOSTS[host] ? url.replace(host, HOSTS[host]) : url;
}

export default {
  api: 1,
  version: 1,
  id: "klmanga",
  name: "KL Manga",
  lang: "ja",
  hosts: ["klz9.com"],
  limits: { api: 2, image: 4 },

  popular(page) {
    if (page > 1) return { items: [], hasMore: false };
    const items = signedJson("/api/manga/trending-daily") || [];
    return { items: items.map(listed), hasMore: false };
  },

  latest(page) { return paged(`/api/manga?page=${page}&limit=${PER_PAGE}`); },

  search(query, page) {
    return paged(`/api/manga/list?search=${mk.util.urlEncode(query)}&sort=Popular&order=desc&page=${page}`);
  },

  follow(url) {
    const path = mk.util.pathOf(url).split("?")[0];
    const m = CHAPTER_LINK.exec(path) || MANGA_LINK.exec(path);
    return m ? this.manga(m[1]) : null;
  },

  manga(key) {
    const m = signedJson(`/api/manga/slug/${key}`);
    const releases = (m.chapters || []).map(c => {
      const n = Number(c.chapter);
      const label = Number.isInteger(n) ? String(n) : String(n);
      return {
        key: String(c.id),
        title: c.name || `Chapter ${label}`,
        number: Number.isFinite(n) ? n : -1,
        lang: "ja",
        date: c.last_update ? mk.util.parseDate(c.last_update) : 0,
      };
    }).sort((a, b) => (a.number - b.number) || (a.date - b.date));

    const facts = [];
    const add = (k, v) => { if (v && String(v).trim() && v !== "Unknown") facts.push([k, String(v).trim()]); };
    add("Author", m.authors);
    if (m.artists && m.artists !== m.authors) add("Artist", m.artists);
    add("Magazine", m.trans_group);
    add("Status", m.m_status === 1 ? "Completed" : "Ongoing");
    if (m.genres) add("Genres", String(m.genres).split(",").map(s => s.trim()).filter(Boolean).join(", "));
    add("Views", m.views);
    if (m.other_name) add("Also known as", String(m.other_name).split(", ").join("\n"));
    add("KL Manga", `${BASE}/${m.slug}.html`);

    const description = m.description ? mk.html(m.description, BASE).wholeText().trim() : "";
    return { key, title: m.name || "", cover: m.cover || "", description, facts, releases };
  },

  open(release) {
    const o = signedJson(`/api/chapter/${release}`);
    const urls = String(o.content || "").split(/\r?\n/)
      .map(s => s.trim())
      .filter(u => u && !CREDITS.has(u))
      .map(rehost);
    return { type: "images", urls };
  },
};
