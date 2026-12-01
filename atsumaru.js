// atsu.moe (Atsumaru) — JSON API + Typesense search.
const BASE = "https://atsu.moe";
const PER_PAGE = 40;
const TYPES = "&types=Manga,Manwha,Manhua,OEL&mediums=Comic";

function image(path) {
  let url;
  if (path.startsWith("http")) url = path;
  else if (path.startsWith("//")) url = "https:" + path;
  else url = `${BASE}/static/${path.replace(/^\/+/, "").replace(/^static\//, "")}`;
  return url.replace(/^https?:?\/\//, "https://cdn.");
}

function cover(o) {
  if (o.poster && typeof o.poster === "object") return cover(o.poster);
  const path = o.mediumImage || o.largeImage || o.image || (typeof o.poster === "string" ? o.poster : "");
  return path ? image(path) : "";
}

function listed(o) {
  return { key: String(o.id), title: o.title || "", cover: cover(o) };
}

function home(kind, page, extra) {
  const offset = (page - 1) * PER_PAGE;
  const data = mk.http.json(`${BASE}/api/home2/${kind}?offset=${offset}&limit=${PER_PAGE}${TYPES}${extra}`);
  const items = (data.items || []).map(listed);
  return { items, hasMore: items.length === PER_PAGE };
}

function details(p) {
  const facts = [];
  const add = (k, v) => { if (v && String(v).trim() && v !== "null") facts.push([k, String(v).trim()]); };
  const names = (arr) => (arr || []).map(x => x.name).filter(Boolean).join(", ");

  const authors = p.authors || [];
  add("Author", names(authors.filter(a => a.type !== "Artist")));
  add("Artist", names(authors.filter(a => a.type === "Artist")));
  add("Status", p.status);
  add("Type", p.type);
  if (p.released > 0) add("Released", new Date(p.released).getUTCFullYear());
  if (p.avgRating > 0) add("Rating", `${Number(p.avgRating).toFixed(1)} / 10`);
  add("Views", p.views);
  add("Genres", names(p.genres));
  add("Tags", names(p.tags));
  if (Array.isArray(p.otherNames)) {
    add("Also known as", p.otherNames.filter(n => n && n !== p.title).join("\n"));
  }
  if (p.anilistId) add("AniList", `https://anilist.co/manga/${p.anilistId}`);
  if (p.malId) add("MyAnimeList", `https://myanimelist.net/manga/${p.malId}`);
  if (p.mangaUpdatesId) add("MangaUpdates", `https://www.mangaupdates.com/series/${p.mangaUpdatesId}`);
  add("Atsumaru", `${BASE}/manga/${p.id}`);

  return {
    description: p.synopsis && p.synopsis !== "null" ? p.synopsis : "",
    facts,
  };
}

export default {
  api: 1,
  version: 1,
  id: "atsumaru",
  name: "Atsumaru",
  lang: "en",
  hosts: ["atsu.moe"],
  limits: { api: 2, image: 4 },

  popular(page) { return home("popular", page, "&timeframe=daily"); },
  latest(page) { return home("recentlyUpdated", page, ""); },

  search(query, page) {
    const filter = "hidden:!=true && isAdult:=false && medium:!=[`Novel`] && views:>0";
    const q = mk.util.urlEncode(query || "*");
    const f = mk.util.urlEncode(filter);
    const o = mk.http.json(
      `${BASE}/collections/manga/documents/search?q=${q}&filter_by=${f}` +
      `&query_by=title,englishTitle,otherNames,authors&query_by_weights=4,3,2,1&num_typos=4,3,2,1` +
      `&page=${page}&per_page=${PER_PAGE}`
    );
    const items = (o.hits || []).map(h => listed(h.document));
    return { items, hasMore: page * PER_PAGE < (o.found || 0) };
  },

  follow(url) {
    const s = mk.util.segments(mk.util.pathOf(url));
    if (s.length >= 2 && (s[0] === "manga" || s[0] === "read")) return this.manga(s[1]);
    return null;
  },

  manga(key) {
    const p = mk.http.json(`${BASE}/api/manga/page?id=${key}`).mangaPage;
    const groups = Object.create(null);
    for (const g of p.scanlators || []) groups[g.id] = { name: g.name || "", score: g.score || 0 };

    const chapters = mk.http.json(`${BASE}/api/manga/allChapters?mangaId=${key}`).chapters || [];
    const releases = chapters.map(c => {
      const g = groups[c.scanlationMangaId];
      return {
        key: `${key}/${c.id}`,
        title: c.title || "",
        number: typeof c.number === "number" ? c.number : -1,
        group: g ? g.name : "",
        lang: "en",
        date: c.createdAt || 0,
        pages: c.pageCount || 0,
        score: g ? g.score : 0,
      };
    }).sort((a, b) => (a.number - b.number) || (a.date - b.date));

    const d = details(p);
    return { key, title: p.title || "", cover: cover(p), description: d.description, facts: d.facts, releases };
  },

  open(release) {
    const [mangaId, chapterId] = release.split("/");
    const data = mk.http.json(`${BASE}/api/read/chapter?mangaId=${mangaId}&chapterId=${chapterId}`).readChapter;
    return { type: "images", urls: (data.pages || []).map(p => image(p.image)) };
  },
};
