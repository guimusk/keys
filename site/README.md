# Keys site

The page at `keys.serkover.com`, in Portuguese. Plain HTML, CSS and JavaScript in one file, with no build step.

| File | What it holds |
| --- | --- |
| `public/index.html` | The page, its styles and its script |
| `public/icone.svg` | The tab icon |
| `wrangler.jsonc` | The Cloudflare Worker that serves `public/` at `keys.serkover.com` |

The app window, the menu bar panel and the other demos run on the same made-up vault as `Keys --sample`
(`Sources/Keys/SampleVault.swift`). Keep them in step with the app when its screens change.

Preview: `python3 -m http.server 4352 --directory site/public`.

Publish (Cloudflare): `npx wrangler deploy --config site/wrangler.jsonc`.
