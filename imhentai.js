// imhentai.xxx (adult galleries, all languages) — uses the shared GalleryAdults theme template.
import { galleryAdults } from "./lib/galleryadults.js";

export default galleryAdults({
  id: "imhentai",
  name: "IMHentai",
  host: "imhentai.xxx",
  base: "https://imhentai.xxx",
  limits: { api: 2, image: 4 },
});
