// Shared template for GalleryAdults sites (IMHentai, HentaiFox, HentaiEra, AsmHentai...).
const SHORTEN_RE = /(\[[^\]]*\]|[({][^)}]*[)}])/g;
const LANGS = {
  english: "en", japanese: "ja", chinese: "zh", korean: "ko", spanish: "es",
  french: "fr", german: "de", russian: "ru", italian: "it", portuguese: "pt",
};
const EXT_MAP = { p: "png", b: "bmp", g: "gif", w: "webp" };

function shorten(title) {
  return title.replace(SHORTEN_RE, "").trim() || title;
}

export function galleryAdults(cfg) {
  const base = cfg.base.replace(/\/$/, "");
  const imgDomain = cfg.imgDomain || cfg.host;
  const searchFlags = cfg.searchFlags || "pp=1&lt=0&dl=0&tr=0&m=1&d=1&w=1&i=1&a=1&g=1&en=1&jp=1&es=1&fr=1&kr=1&de=1&ru=1";

  function listing(url) {
    const html = mk.http.text(url);
    if (html.includes("Overload... Please use the advanced search")) {
      throw new Error(`${cfg.name} search is overloaded, try again later`);
    }
    const doc = mk.html(html, url);
    const items = [];
    for (const e of doc.select("div.thumb")) {
      const link = e.selectFirst(".inner_thumb a")?.absUrl("href");
      const title = e.selectFirst(".caption")?.text();
      if (!link || !title) continue;
      const img = e.selectFirst(".inner_thumb img");
      items.push({ key: mk.util.pathOf(link), title: shorten(title), cover: img ? img.imgAttr() : "" });
    }
    const hasMore = doc.selectFirst(".pagination li.active + li:not(.disabled), a[rel='next']") !== null;
    return { items, hasMore };
  }

  function pageUrls(doc) {
    const input = (id) => {
      const v = doc.selectFirst(`input#${id}`)?.attr("value") || "";
      if (!v) throw new Error(`no ${id} on the gallery page`);
      return v;
    };
    const prefix = `https://m${input("load_server")}.${imgDomain}/${input("load_dir")}/${input("load_id")}`;
    const sc = doc.select("script").map(s => s.data()).find(s => s.includes("parseJSON"));
    if (!sc) throw new Error("no page list on the gallery page");
    const raw = sc.split("$.parseJSON('")[1]?.split("');")[0]?.trim();
    const json = JSON.parse(raw);
    return Object.keys(json).map(k => parseInt(k, 10)).sort((a, b) => a - b).map(n => {
      const code = String(json[String(n)]).split(",")[0];
      return `${prefix}/${n}.${EXT_MAP[code] || "jpg"}`;
    });
  }

  return {
    api: 1,
    version: cfg.version || 1,
    id: cfg.id,
    name: cfg.name,
    lang: "all",
    nsfw: true,
    hosts: cfg.hosts || [cfg.host],
    limits: cfg.limits || { api: 2, image: 4 },

    popular(page) { return listing(`${base}/popular/?page=${page}`); },
    latest(page) { return listing(`${base}/?page=${page}`); },
    search(query, page) { return listing(`${base}/search/?${searchFlags}&key=${mk.util.urlEncode(query)}&page=${page}`); },

    follow(url) {
      const s = mk.util.segments(mk.util.pathOf(url));
      if ((s[0] === "gallery" || s[0] === "view") && s[1] && /^\d+$/.test(s[1])) {
        return this.manga(`/gallery/${s[1]}/`);
      }
      return null;
    },

    manga(key) {
      const doc = mk.http.html(base + key);
      const g = doc.selectFirst(".gallery_first");
      if (!g) throw new Error("no gallery on the page");
      const full = g.selectFirst("h1")?.text() || "";
      const rows = Object.create(null);
      for (const li of g.select("li:has(.tags_text)")) {
        const label = li.selectFirst(".tags_text").text().replace(/:$/, "");
        const values = li.select("a.tag").map(a => a.ownText().trim()).filter(Boolean);
        if (values.length) rows[label] = values;
      }
      const pages = doc.selectFirst("input#load_pages")?.attr("value") || "";
      const facts = Object.entries(rows).map(([k, v]) => [k, v.join(", ")]);
      if (pages) facts.push(["Pages", pages]);
      const sub = g.selectFirst(".subtitle")?.ownText().trim() || "";
      if (sub) facts.push(["Alternative title", sub]);
      const short = shorten(full);
      if (full !== short) facts.push(["Full title", full]);

      let lang = "";
      for (const l of rows.Languages || []) {
        const mapped = LANGS[l.toLowerCase()];
        if (mapped) { lang = mapped; break; }
      }
      try { mk.memo.set(`pages:${key}`, pageUrls(doc), 10 * 60_000); } catch (_) {}

      const coverEl = g.selectFirst(".left_cover img");
      return {
        key,
        title: short,
        cover: coverEl ? coverEl.imgAttr() : "",
        description: "",
        facts,
        releases: [{ key, title: pages ? `${pages} pages` : "Gallery", number: -1, lang }],
      };
    },

    open(release) {
      let urls = mk.memo.get(`pages:${release}`);
      if (!urls) urls = pageUrls(mk.http.html(base + release));
      return { type: "images", urls };
    },
  };
}
