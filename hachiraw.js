// hachiraw.net (Japanese raws) — server-rendered HTML behind Cloudflare (handled automatically by Mekuri).
const BASE = "https://hachiraw.net";
const NUMBER_RE = /\d+(?:\.\d+)?/;

function fixCover(url) {
  return url ? url.replace("https://i0.wp.com/cdn.kumaraw.com/", "https://cdn.hachiraw.net/") : "";
}

function listing(page, query, order) {
  const params = [];
  if (query) params.push("search=" + mk.util.urlEncode(query));
  if (order) params.push("order_by=" + order);
  const url = `${BASE}/list-manga` + (page > 1 ? `/${page}` : "") + (params.length ? `?${params.join("&")}` : "");
  const doc = mk.http.html(url);
  const items = [];
  for (const e of doc.select("div.ng-scope > div.top-15")) {
    const a = e.selectFirst("a.ng-binding.SeriesName");
    if (!a) continue;
    const img = e.selectFirst("img.img-fluid");
    items.push({ key: mk.util.pathOf(a.absUrl("href")), title: a.text(), cover: fixCover(img ? img.absUrl("src") : "") });
  }
  return { items, hasMore: doc.selectFirst("ul.pagination li:contains(→)") !== null };
}

export default {
  api: 1,
  version: 1,
  id: "hachiraw",
  name: "Hachiraw",
  lang: "ja",
  hosts: ["hachiraw.net"],
  limits: { api: 2, image: 4 },

  popular(page) { return listing(page, "", "views"); },
  latest(page) { return listing(page, "", "lastest"); },
  search(query, page) { return listing(page, query, null); },

  follow(url) {
    const s = mk.util.segments(mk.util.pathOf(url));
    return s.length >= 2 && s[0] === "manga" ? this.manga(`/manga/${s[1]}`) : null;
  },

  manga(key) {
    const doc = mk.http.html(BASE + key);
    const row = doc.selectFirst("div.BoxBody > div.row");
    if (!row) throw new Error("no manga details on the page");
    const title = row.selectFirst("h1")?.text() || "";
    const facts = [];
    for (const li of row.select("li.list-group-item:has(span.mlabel)")) {
      const label = li.selectFirst("span.mlabel").text().replace(/:$/, "").trim();
      const links = li.select("a").map(a => a.text()).filter(Boolean).join(", ");
      const value = links || li.ownText().trim();
      if (value && value !== "-") facts.push([label, value]);
    }
    facts.push(["Hachiraw", BASE + key]);

    const releases = doc.select("a.ChapterLink").map(a => {
      const name = a.selectFirst("span")?.text() || a.text();
      const numMatch = NUMBER_RE.exec(name);
      const dateStr = a.selectFirst("span.float-right")?.text().trim() || "";
      return {
        key: mk.util.pathOf(a.absUrl("href")),
        title: name,
        number: numMatch ? parseFloat(numMatch[0]) : -1,
        lang: "ja",
        date: dateStr ? mk.util.parseDate(dateStr, "d-M-yyyy") : 0,
      };
    }).reverse();

    const img = row.selectFirst("img.img-fluid");
    return {
      key,
      title,
      cover: fixCover(img ? img.absUrl("src") : ""),
      description: row.select("div.Content").map(e => e.text()).join(" ").trim(),
      facts,
      releases,
    };
  },

  open(release) {
    const urls = mk.http.html(BASE + release).select("#TopPage img").map(i => i.absUrl("src").trim()).filter(Boolean);
    return { type: "images", urls };
  },
};
