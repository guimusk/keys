# Keys site

The page at `keys.serkover.com`, in Portuguese. Plain HTML, CSS and JavaScript, with no build step.

| File | What it holds |
| --- | --- |
| `public/index.html` | The page and its styles |
| `public/site.js` | Its script |
| `public/icone.svg` | The tab icon |
| `public/_headers` | The security headers Cloudflare sends with every file |
| `wrangler.jsonc` | The Cloudflare Worker that serves `public/` at `keys.serkover.com` |

The app window, the menu bar panel and the open access run on the same made-up vault as `Keys --sample`
(`Sources/Keys/SampleVault.swift`), with Gmail in place of Vercel and recovery codes added. `gmail.png` is
what `SiteIcon` gets from `mail.google.com`, drawn by the steps of `IconImage`. The SSH agent, password
review and `.env` demos have examples of their own. Keep them all in step with the app when its screens,
or the words of the Touch ID prompt (`AgentService.describe`), change.

The page loads nothing from anyone else: no fonts, scripts, images or analytics. The policy in
`_headers` enforces it, so a script written in the HTML or an address from outside won't run.

Preview, with the headers: `npx wrangler@4.176.0 dev --config site/wrangler.jsonc`. Check the browser's
console for anything the policy refused.

Publish (Cloudflare): `npx wrangler@4.176.0 deploy --config site/wrangler.jsonc`. Then open the real page
in a browser and check its console too: Cloudflare can add scripts of its own on the way out (Web
Analytics does), which the preview never shows. The policy blocks them; turn them off for this address
in Cloudflare's dashboard.

The version is fixed because the command runs with the Cloudflare login. Move it by hand, to one that has
been out for a week.
