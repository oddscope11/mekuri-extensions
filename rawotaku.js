// jmanga.gripe (Raw Otaku mirror, Japanese raws) — uses the shared MangaReader theme template.
import { mangaReader } from "./lib/mangareader.js";

export default mangaReader({
  version: 2,
  id: "rawotaku",
  name: "Raw Otaku",
  lang: "ja",
  hosts: ["jmanga.gripe", "rawotaku.com"],
  base: "https://jmanga.gripe",
  limits: { api: 2, image: 4 },
});
