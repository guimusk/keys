# Keys site

The page at `keys.serkover.com`, in Portuguese. Plain HTML, CSS and JavaScript, with no build step.

| File | What it holds |
| --- | --- |
| `public/index.html` | The page and its styles |
| `public/site.js` | Its script |
| `public/icone.svg` | The tab icon |
| `public/_headers` | The security headers Cloudflare sends with every file |
| `wrangler.jsonc` | The Cloudflare Worker that serves `public/` at `keys.serkover.com` |

The app window, the menu bar panel and the other demos run on the same made-up vault as `Keys --sample`
(`Sources/Keys/SampleVault.swift`). Keep them in step with the app when its screens change.

The page loads nothing from anyone else: no fonts, scripts, images or analytics. The policy in
`_headers` enforces it, so a script written in the HTML or an address from outside won't run.

Preview, with the headers: `npx wrangler dev --config site/wrangler.jsonc`. Check the browser's console
for anything the policy refused.

Publish (Cloudflare): `npx wrangler deploy --config site/wrangler.jsonc`.
