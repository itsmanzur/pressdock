/**
 * node release-urls.cjs <latest.json> <assets.json> <download base url>
 *
 * tauri-action writes api.github.com asset addresses into latest.json. Those count against GitHub's limit of 60
 * requests per hour and IP address, so updates fail with 403 on busy or shared connections. Replace them with the
 * plain download addresses, which have no such limit. assets.json is `gh release view --json assets`.
 */
const fs = require('fs');
const [file, assetsFile, base] = process.argv.slice(2);
const latest = JSON.parse(fs.readFileSync(file, 'utf8'));
const names = new Map(JSON.parse(fs.readFileSync(assetsFile, 'utf8')).assets.map((a) => [a.apiUrl, a.name]));
for (const [platform, p] of Object.entries(latest.platforms)) {
  if (names.has(p.url)) p.url = `${base}/${encodeURIComponent(names.get(p.url))}`;
  if (!p.url.startsWith(`${base}/`)) throw new Error(`${platform}: no release file for ${p.url}`);
}
fs.writeFileSync(file, JSON.stringify(latest, null, 2) + '\n');
