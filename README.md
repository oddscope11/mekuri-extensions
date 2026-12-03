# Mekuri Extensions

Web source extensions for Mekuri.

## Add in Mekuri

Open **Browse → Extensions → Repos → Add repo** and paste the URL to `index.json` (for example, `https://raw.githubusercontent.com/<user>/mekuri-extensions/main/index.json`).

## Included sources

- `atsumaru.js` — Atsumaru (`en`)
- `dynasty.js` — Dynasty Scans (`en`)
- `hachiraw.js` — Hachiraw (`ja`)
- `imhentai.js` — IMHentai (`all`, 18+, via `lib/galleryadults.js`)
- `klmanga.js` — KL Manga (`ja`)
- `mangadex.js` — MangaDex (`all`)
- `pdftoshokan.js` — PDFToshokan (`ja`, container volumes)
- `rawfree.js` — Rawfree (`ja`)
- `rawotaku.js` — Raw Otaku (`ja`, via `lib/mangareader.js`)

## Updating the index

```bash
../mekuri/tools/ext.sh index . --name "Mekuri"
```
