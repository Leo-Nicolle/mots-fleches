import fs from 'node:fs';
const [src, dst] = process.argv.slice(2);
fs.rmSync(dst, { recursive: true, force: true }); fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src).filter((f) => f.endsWith('.html')).sort();
const headers = new Map();
for (const f of files) {
  let h = fs.readFileSync(`${src}/${f}`, 'utf8');
  h = h.replace(/(<div[^>]*>)<svg data-figure="[^"]*"><\/svg>(<div class="main-layout")/, '$1$2'); // offscreen thumbnail renderer
  h = h.replace(/^(<!--[^\n]*-->\n)<div>([\s\S]*)<\/div>\n$/, '$1$2\n');
  h = h.replace(/ placeholder="Please Input"/g, '').replace(/ value=""/g, '');
  // shared site header
  h = h.replace(/<header class="header">[\s\S]*?<\/header>/, (m) => {
    if (m.includes('header-breadcrumb')) return m; // page-specific breadcrumb: keep inline
    const key = m.includes('Plus de liens') ? 'site-header' : 'site-header-logged-out';
    headers.set(key, m);
    return `<header data-include="_${key}.html"></header>`;
  });
  fs.writeFileSync(`${dst}/${f}`, h);
}
for (const [k, m] of headers) fs.writeFileSync(`${dst}/_${k}.html`, `<!-- shared: ${k} (56px dark bar, already restyled) -->\n${m.replace('router-link-active router-link-exact-active ', '')}\n`);
console.log([...headers.keys()], files.length);
