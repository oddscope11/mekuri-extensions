// Shared template for MangaReader.to-style sites (e.g. Raw Otaku).
export function mangaReader(cfg) {
  const base = cfg.base.replace(/\/$/, "");
  const lang = cfg.lang || "en";
  const chapSel = cfg.chapterSelector || `#${lang}-chaps > li.chapter-item`;

  function listing(url) {
    const doc = mk.http.html(url);
    const items = doc.select(".manga_list-sbs .manga-poster").map(a => {
      const img = a.selectFirst("img");
      return {
        key: mk.util.pathOf(a.absUrl("href")),
        title: img ? img.attr("alt") : "",
        cover: img ? img.imgAttr() : "",
      };
    });
    return { items, hasMore: doc.selectFirst("ul.pagination > li.active + li") !== null };
  }

  return {
    api: 1,
    version: cfg.version || 1,
    id: cfg.id,
    name: cfg.name,
    lang,
    nsfw: !!cfg.nsfw,
    hosts: cfg.hosts || [cfg.host],
    limits: cfg.limits || { api: 2, image: 4 },

    popular(page) { return listing(`${base}/filter/?sort=most-viewed&p=${page}`); },
    latest(page) { return listing(`${base}/filter/?sort=latest-updated&p=${page}`); },
    search(query, page) { return listing(`${base}/?q=${mk.util.urlEncode(query)}&p=${page}`); },

    follow(url) {
      if (cfg.follow) return cfg.follow.call(this, url);
      const s = mk.util.segments(mk.util.pathOf(url));
      if (s[0] !== "read" || s.length < 2) return null;
      return this.manga(s.length === 2 ? `/read/${s[1]}/` : `/read/${s[1]}-raw/`);
    },

    manga(key) {
      const doc = mk.http.html(base + key);
      const d = doc.selectFirst("#ani_detail");
      if (!d) throw new Error("no manga details on the page");
      const title = d.selectFirst(".manga-name")?.ownText() || "";
      const facts = [];
      const alt = d.selectFirst(".manga-name-or")?.ownText() || "";
      if (alt && alt !== title) facts.push(["Alternative title", alt]);

      for (const item of d.select(".anisc-info > .item")) {
        const head = item.selectFirst(".item-head");
        if (!head) continue;
        const headText = head.text();
        let val = item.text();
        if (val.startsWith(headText)) val = val.slice(headText.length);
        val = val.trim().replace(/,+$/, "").trim();
        if (val) facts.push([headText.replace(/:$/, ""), val]);
      }
      const genres = d.select(".genres > a").map(a => a.ownText()).filter(Boolean).join(", ");
      if (genres) facts.push(["Genres", genres]);

      const releases = doc.select(chapSel).map(li => {
        const a = li.selectFirst("a");
        const num = parseFloat(li.attr("data-number"));
        return {
          key: `${mk.util.pathOf(a.absUrl("href"))}#${li.attr("data-id")}`,
          title: a.selectFirst(".name strong")?.text() || a.selectFirst(".name")?.text() || a.text(),
          number: Number.isFinite(num) ? num : -1,
          lang,
        };
      }).sort((a, b) => a.number - b.number);

      const coverEl = d.selectFirst("img");
      return {
        key,
        title,
        cover: coverEl ? coverEl.imgAttr() : "",
        description: d.selectFirst(".description")?.ownText() || "",
        facts,
        releases,
      };
    },

    imageHeaders(url) { return { Referer: url }; },

    open(release) {
      const sep = release.lastIndexOf("#");
      const chapter = sep >= 0 ? release.slice(0, sep) : release;
      const id = sep >= 0 ? release.slice(sep + 1) : "";
      if (!id) throw new Error("no chapter id");
      const data = mk.http.json(`${base}/json/chapter?mode=vertical&id=${id}`, {
        headers: {
          Accept: "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          Referer: base + chapter,
        },
      });
      const frag = mk.html(data.html || "", base, { fragment: true });
      const urls = frag.select(".container-reader-chapter > div > img").map(i => i.imgAttr()).filter(Boolean);
      return { type: "images", urls, headers: (url) => ({ Referer: url }) };
    },
  };
}
