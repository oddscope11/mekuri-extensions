// rawotaku.com (Japanese raws) — uses the shared MangaReader theme template.
import { mangaReader } from "./lib/mangareader.js";

export default mangaReader({
  id: "rawotaku",
  name: "Raw Otaku",
  lang: "ja",
  host: "rawotaku.com",
  base: "https://rawotaku.com",
  limits: { api: 2, image: 4 },
});
