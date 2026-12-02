# AGENTS.md — Mekuri Extensions

Web source extensions for [Mekuri](../mekuri): plain ES modules executed inside Mekuri's sandboxed QuickJS-ng runtime (`api: 1`).

## Commands (run from this repo, using Mekuri's desktop CLI)

```bash
../mekuri/tools/ext.sh info  atsumaru.js
../mekuri/tools/ext.sh run   atsumaru.js popular 1
../mekuri/tools/ext.sh run   atsumaru.js search "witch hat" 1
../mekuri/tools/ext.sh run   atsumaru.js manga <key>
../mekuri/tools/ext.sh run   atsumaru.js follow "https://atsu.moe/manga/<key>"
../mekuri/tools/ext.sh run   atsumaru.js open <releaseKey>
../mekuri/tools/ext.sh check atsumaru.js "witch hat"
../mekuri/tools/ext.sh index . --name "Mekuri"   # regenerate index.json after ANY edit
./watch.py                                       # check Keiyoushi/Mihon for new upstream commits
./watch.py diff atsumaru                         # inspect upstream patch diffs to mirror
./watch.py mark atsumaru <sha>                   # record synced upstream commit
```

Local test on a connected phone:
```bash
adb reverse tcp:8000 tcp:8000
python3 -m http.server 8000
# In Mekuri: Browse -> Extensions -> Repos -> Add repo -> http://127.0.0.1:8000/index.json
```

## Extension Contract

One `.js` file per source at repo root (shared templates live in `lib/`). Export a single default object:

```js
export default {
  api: 1,
  version: 1,            // bump on functional changes
  id: "example",         // lowercase [a-z0-9_-], stable (DB keys manga by source id)
  name: "Example",
  lang: "en",            // BCP 47 tag, or "all" for multi-language sites
  nsfw: false,           // optional, default false
  hosts: ["example.com"],// hosts claimed by Share-to-Mekuri / site links
  limits: { api: 2, image: 4 }, // requests/sec enforced by the app
  container: false,      // true if open() downloads a whole volume (PDF/CBZ/custom)

  popular(page) {},              // -> { items: [{ key, title, cover }], hasMore }
  latest(page) {},               // -> { items, hasMore }
  search(query, page) {},        // -> { items, hasMore }
  manga(key) {},                 // -> { key, title, cover, description, facts: [[label, value]], releases }
  open(release, { cachedOnly }) {}, // -> delivery descriptor (or null when cachedOnly && not cached)

  // Optional hooks:
  follow(url) {},                // full URL -> manga object or null
  cover(key, existingUrl) {},    // lazy cover URL resolver (only if listings omit covers)
  imageHeaders(url) {},          // per-image headers (e.g. { Referer: url }) for covers & pages
};
```

### Release shape (`manga().releases`, in reading order)
`{ key, title, number, group, lang, date, pages, score }`
- `number`: float chapter number, or `-1` when unknown (releases with the same number are grouped into one chapter by the app).
- `date`: epoch milliseconds (`0` if unknown).
- `score`: integer tie-breaker (e.g. `1` for English on multi-lang sites, or scanlator vote score).

### Delivery descriptors returned by `open(release, { cachedOnly })`
- `{ type: "images", urls, headers? }` — `headers` can be an object `{ ... }` or a function `(url) => ({ ... })`.
- `{ type: "file", file, format? }` — `file` is a `mk.file` handle; Mekuri sniffs PDF/CBZ/RAR automatically (`format`: `"auto" | "pdf" | "zip" | "rar"`).
- `{ type: "slices", file, slices: [[offset, length], ...] }` — random-access page byte slices inside a cached file on disk (no format-specific code in the app).

## Toolbox (`globalThis.mk`)

- **`mk.http`**: `fetch(url, opts)` → `{ status, ok, url, headers, cookies, body }`; `text(url, opts)`; `json(url, opts)`; `html(url, opts)`.
  `opts`: `{ method?, headers?, body?, cache? (default true), image? (default false) }`.
  Rate limits, HTTP cache, and Cloudflare browser checks (`Gate`) are handled automatically by the app—do not catch or work around Cloudflare.
- **`mk.html(str, baseUrl?, { fragment? })`** (jsoup): `select(css)`, `selectFirst(css)`, `text()`, `ownText()`, `wholeText()`, `html()`, `data()`, `tagName()`, `attr(name)`, `absUrl(name)`, `hasAttr(name)`, `classes()`, `imgAttr()`.
- **`mk.crypto`**: `sha256(s)`, `md5(s)`, `hmacSha256(key, s)`, `base64Encode(s)`, `base64Decode(s)`, `aesDecrypt(b64, key, { iv?, mode?, keyCharset? })`.
- **`mk.util`**: `pathOf(url)`, `segments(path)`, `urlEncode(s)`, `urlDecode(s)`, `resolveUrl(base, rel)`, `normalizeJa(s)`, `parseDate(str, pattern?)`.
- **`mk.file`**: `existing(key)`, `download(key, url, { headers?, image? })` → handle with `.size`, `.readAscii(off, len)`, `.readBytes(off, len)`, `.readU32BE(off)`, `.patch(skip, prefix, { base64? })`.
- **`mk.memo`**: `get(key)`, `set(key, val, ttlMs?)` (bounded per-source in-memory cache).
- **`mk.prefs`**: `{ saveData }`.

## Porting from Mihon Extensions (Cookbook)

1. **Keep** the site's endpoints, headers, CSS selectors, JSON field mappings, URL matching (`getMangaByUrl` → `follow`), and rate limits.
2. **Drop** DTO classes, coroutines, preference screens, filter UIs, and manual chapter dedupe/blacklists (Mekuri deduplicates releases by chapter number and remembers preferred group per manga).
3. **Store paths, not full URLs**, as `key` whenever the site uses path slugs (`mk.util.pathOf(url)`), so domain changes preserve reading progress.
4. **Multi-language sites** are ONE source (`lang: "all"`) with each release carrying its own `lang` (see `mangadex.js`, `imhentai.js`).
5. **Reuse `lib/` themes** (`lib/mangareader.js`, `lib/galleryadults.js`) when porting a clone site; add a new `lib/<theme>.js` whenever 2+ sites share a platform (Madara, FoolSlide, WordPress, etc.).
6. **Before committing**: bump `version` on modified sources, run `../mekuri/tools/ext.sh index . --name "Mekuri"`, and verify with `../mekuri/tools/ext.sh check <file.js>`.
