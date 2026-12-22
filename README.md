# burkefutures-site

Mirror of the public burkefutures.com website (BFG Trading), captured from the live site on Dec 22, 2026.

This repo is a source copy only. It is **not** connected to GitHub Pages and does not serve burkefutures.com.
The live site runs on Network Solutions (Web.com) Apache/PHP hosting behind the Cloudflare proxy.

## What is included
- All public HTML pages, CSS, JS, images, `data/x-posts.json`, and the `levels/` data and archive (BTC/Gold tracker JSON, latest and dated ladder PNG/PDF, Past levels indexes).
- Cloudflare email obfuscation was reversed so the public `mailto:db@burkefutures.com` links appear as in the original source.

## What is NOT included (server-side, lives only on the origin host)
- `forms/submit.php`, `forms/smtp-*.php`, `forms/private/`, `forms/leads.csv` (inquiry form handler and lead log)
- `lead.php` (form token), `flip-count.php` (flip counter)
- `api/btc.php`, `api/pyth-token.php`, `api/pyth-change.php` (live BTC widget)
- `levels-upload/` (HTTPS upload endpoint used by popkick71/bfg-levels-automation)
- `.htaccess` rules

The daily levels files under `levels/` are overwritten on the live site by `popkick71/bfg-levels-automation`; this copy is a snapshot.
