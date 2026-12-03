// rawfree.guru (formerly rawfree.news; Japanese raws) — WordPress "Zing" theme.
// Ported from Keiyoushi src/ja/rawfree + lib-multisrc/zing (ZingBase). Old domains redirect to the current one,
// and keys are paths, so only BASE needs updating when the site moves again.
// Pages are not in the chapter HTML: the reader posts to admin-ajax `decode_images` in batches until `going` is 0.
const BASE = "https://rawfree.guru";
const AJAX = BASE + "/wp-admin/admin-ajax.php";
const TITLE_SUFFIX_RE = /\s*\(Raw\s*[-–]\s*Free\)/g; // lists use an en dash, some series pages a hyphen
const ZING_CONFIG_RE = /zing\s*=\s*(\{.*?\})/;
const POST_ID_RE = /\bp:\s*(\d+)/;
const CHAPTER_NO_RE = /第\s*(\d+(?:\.\d+)?)\s*話/;
const NUMBER_RE = /\d+(?:\.\d+)?/;
const PAGES_TTL = 60 * 60 * 1000;

const cleanTitle = (s) => (s || "").replace(TITLE_SUFFIX_RE, "").trim();

// "/browse/" + page -> "/browse/page/2/"; WordPress wants the trailing slash.
function pageUrl(page, ...segments) {
  let path = segments.map(s => "/" + s).join("");
  if (page > 1) path += `/page/${page}`;
  return BASE + path + "/";
}

function card(e) {
  const a = e.selectFirst(".ma-name a");
  if (!a) return null;
  const img = e.selectFirst(".thumb img");
  return { key: mk.util.pathOf(a.absUrl("href")), title: cleanTitle(a.text()), cover: img ? img.absUrl("src") : "" };
}

function listPage(url) {
  const doc = mk.http.html(url);
  const items = doc.select(".entry-ma").map(card).filter(Boolean);
  return { items, hasMore: doc.selectFirst(".pagination a.next") !== null };
}

function zingConfig(doc) {
  const script = doc.selectFirst("script:containsData(zing =)");
  const m = script ? ZING_CONFIG_RE.exec(script.data()) : null;
  return m ? JSON.parse(m[1]) : null;
}

function chapterNumber(name) {
  const m = CHAPTER_NO_RE.exec(name) || NUMBER_RE.exec(name);
  return m ? parseFloat(m[1] || m[0]) : -1;
}

export default {
  api: 1,
  version: 1,
  id: "rawfree",
  name: "Rawfree",
  lang: "ja",
  nsfw: false, // upstream: ContentWarning.MIXED (a few ecchi titles)
  hosts: ["rawfree.guru", "rawfree.news"],
  limits: { api: 2, image: 4 },

  // The ranking page is a single, unpaginated list.
  popular(page) {
    if (page > 1) return { items: [], hasMore: false };
    const doc = mk.http.html(pageUrl(1, "ranking"));
    return { items: doc.select(".entry-ma").map(card).filter(Boolean), hasMore: false };
  },

  latest(page) { return listPage(pageUrl(page, "browse")); },

  // Search has no pagination links; past the last page (or with no results) the site redirects to its home page.
  search(query, page) {
    if (!query) return this.latest(page);
    const doc = mk.http.html(pageUrl(page) + "?s=" + mk.util.urlEncode(query));
    const items = doc.select("body.search-results .entry-ma").map(card).filter(Boolean);
    return { items, hasMore: items.length > 0 };
  },

  // Series (/manga-raw/<slug>/) or a chapter page (/<slug>/), which links its series.
  follow(url) {
    const s = mk.util.segments(mk.util.pathOf(url).split(/[?#]/)[0]);
    if (s.length === 2 && s[0] === "manga-raw") return this.manga(`/manga-raw/${s[1]}/`);
    if (s.length === 1) {
      const a = mk.http.html(`${BASE}/${s[0]}/`).selectFirst(".manga-name a");
      if (!a) return null;
      const p = mk.util.segments(mk.util.pathOf(a.absUrl("href")));
      return p.length >= 2 && p[0] === "manga-raw" ? this.manga(`/manga-raw/${p[1]}/`) : null;
    }
    return null;
  },

  manga(key) {
    const doc = mk.http.html(BASE + key);
    const info = doc.selectFirst(".ma-box");
    if (!info) throw new Error("no manga details on the page");

    const facts = [];
    const status = info.selectFirst("h1.name + span")?.text().trim();
    if (status) facts.push(["Status", status === "OnGoing" ? "Ongoing" : status]);
    const genres = info.select(".genres-wrap a").map(a => a.text()).filter(Boolean);
    if (genres.length) facts.push(["Genres", genres.join(", ")]);
    const views = info.selectFirst("div:has(> h1.name) + p")?.text().trim();
    if (views) facts.push(["Views", views]);
    facts.push(["Rawfree", BASE + key]);

    const releases = doc.select(".entry-chapter").map(e => {
      const a = e.selectFirst("a");
      if (!a) return null;
      const name = a.text().trim();
      const date = e.selectFirst(".date")?.text().trim() || "";
      return {
        key: mk.util.pathOf(a.absUrl("href")),
        title: name,
        number: chapterNumber(name),
        lang: "ja",
        date: date ? mk.util.parseDate(date, "M月 d, yyyy") : 0,
      };
    }).filter(Boolean).reverse(); // site lists newest first

    const img = info.selectFirst(".main-thumb img");
    return {
      key,
      title: cleanTitle(info.selectFirst("h1.name")?.text()),
      cover: img ? img.absUrl("src") : "",
      description: info.selectFirst(".note-box")?.wholeText().trim() || "",
      facts,
      releases,
    };
  },

  open(release, { cachedOnly } = {}) {
    const memoKey = "pages:" + release;
    const memo = mk.memo.get(memoKey);
    if (memo) return { type: "images", urls: memo };
    if (cachedOnly) return null; // the page list needs live ajax calls

    const chapterUrl = BASE + release;
    // Fresh copy: the ajax nonce in the page expires.
    const doc = mk.http.html(chapterUrl, { cache: false });
    const reader = doc.selectFirst("script:containsData(decode_images)");
    const postId = reader ? POST_ID_RE.exec(reader.data()) : null;
    const config = zingConfig(doc);
    if (!postId || !config) throw new Error("画像が見つかりません (no reader on the chapter page)");

    const headers = {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      Accept: "application/json, text/javascript, */*; q=0.01",
      Origin: BASE,
      Referer: chapterUrl,
    };
    const enc = mk.util.urlEncode;
    const urls = [];
    let imgIndex = 0;
    // Images so far, posted back like the site's reader does (the site keeps them as its copy of the chapter).
    let content = "";
    for (;;) {
      const body = [
        "action=z_do_ajax",
        "_action=decode_images",
        "p=" + postId[1],
        "img_index=" + imgIndex,
        "content=" + enc(content),
        "nonce=" + enc(config.nonce),
      ].join("&");
      const res = mk.http.json(AJAX, { method: "POST", headers, body, cache: false });
      const html = res.mes || "";
      content += html;
      const batch = mk.html(html, BASE, { fragment: true }).select("img").map(i => i.absUrl("src").trim()).filter(Boolean);
      urls.push(...batch);
      const next = parseInt(res.img_index, 10) || 0;
      const advanced = next > imgIndex;
      imgIndex = next;
      // Past the last page the site can keep answering going = 1 with no images; a cursor that doesn't move would never end.
      if (Number(res.going) !== 1 || batch.length === 0 || !advanced) break;
    }
    if (!urls.length) throw new Error("no images returned by the reader");
    mk.memo.set(memoKey, urls, PAGES_TTL);
    return { type: "images", urls };
  },
};
