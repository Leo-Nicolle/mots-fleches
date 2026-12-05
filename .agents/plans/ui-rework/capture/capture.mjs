// Temporary: renders each page and writes compressed, script-free HTML snapshots.
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const BASE = 'http://localhost:5199';
const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' });
const p = await ctx.newPage();
p.on('dialog', (d) => d.dismiss());

// In-page DOM compressor
const compress = ([rootSel, SIMPLIFY]) => {
  eval(SIMPLIFY);
  const KEEP = new Set(['href', 'type', 'placeholder', 'value', 'role', 'aria-label', 'title', 'alt',
    'disabled', 'checked', 'for', 'name', 'colspan', 'rowspan', 'selected', 'readonly']);
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'CANVAS']);
  const root = document.querySelector(rootSel);
  if (!root) return '';
  const hidden = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return true;
    const r = el.getBoundingClientRect();
    return r.width === 0 && r.height === 0 && cs.position !== 'fixed' && !el.childElementCount;
  };
  const cleanClass = (c) => c.split(/\s+/).filter((k) => k && !/^(__|v-|data-v)/.test(k)
    && !/(--(medium|small|large|tiny)-size|state-border|__border|__wave|-transition|-enter|-leave)/.test(k)).join(' ');
  const walk = (src) => {
    if (src.nodeType === 3) {
      const t = src.textContent.replace(/\s+/g, ' ');
      return t.trim() ? document.createTextNode(t) : null;
    }
    if (src.nodeType !== 1 || DROP_TAGS.has(src.tagName)) return null;
    if (hidden(src)) return null;
    const tag = src.tagName.toLowerCase();
    if (tag === 'svg') {
      const r = src.getBoundingClientRect();
      if (r.right < 0 || r.bottom < 0 || r.left > innerWidth * 3 || getComputedStyle(src).opacity === '0') return null;
      const s = document.createElement('svg');
      const big = r.width > 48 || r.height > 48;
      s.setAttribute(big ? 'data-figure' : 'data-icon',
        big ? `${src.closest('[class*=thumb],[class*=Thumb],[class*=grid]') ? 'grid render' : 'illustration'} ${Math.round(r.width)}x${Math.round(r.height)}`
            : (src.getAttribute('aria-label') || src.closest('[class*=icon]')?.className?.toString().split(' ')[0] || 'icon'));
      return s;
    }
    if (tag === 'img') {
      const i = document.createElement('img');
      i.setAttribute('alt', src.alt || (src.src.startsWith('data:') ? 'logo' : src.src.split('/').pop()));
      return i;
    }
    const el = document.createElement(tag);
    for (const a of src.attributes) {
      if (a.name === 'class') { const c = cleanClass(a.value); if (c) el.setAttribute('class', c); }
      else if (KEEP.has(a.name)) el.setAttribute(a.name, a.value.slice(0, 120));
    }
    if ((tag === 'input' || tag === 'textarea') && src.value) el.setAttribute('value', src.value.slice(0, 80));
    if (tag === 'input' && src.checked) el.setAttribute('checked', '');
    for (const c of src.childNodes) { const w = walk(c); if (w) el.appendChild(w); }
    return el;
  };
  const out = walk(root);
  if (!out) return '';
  simplifyNaive(out);
  // unwrap meaningless wrappers & drop empties, repeat to fixpoint
  const meaningful = (e) => ['input', 'textarea', 'select', 'button', 'svg', 'img', 'hr', 'a', 'kbd', 'label', 'option', 'i'].includes(e.tagName.toLowerCase());
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of [...out.querySelectorAll('*')].reverse()) {
      if (!e.parentNode) continue;
      if (!meaningful(e) && !e.textContent.trim() && !e.querySelector('input,textarea,select,button,svg,img,hr')) { e.remove(); changed = true; continue; }
      const t = e.tagName.toLowerCase();
      if ((t === 'div' || t === 'span') && e.attributes.length === 0) {
        e.replaceWith(...e.childNodes); changed = true; continue;
      }
      if ((t === 'div' || t === 'span') && e.childNodes.length === 1 && e.firstChild.nodeType === 1
          && e.firstChild.tagName === e.tagName && !e.firstChild.attributes.length) {
        e.replaceChildren(...e.firstChild.childNodes); changed = true;
      }
    }
  }
  // collapse long runs of identical siblings (e.g. 100 word rows) — keep first 6
  for (const parent of out.querySelectorAll('*')) {
    const kids = [...parent.children];
    if (kids.length > 8) {
      const sig = (k) => k.tagName + '.' + (k.getAttribute('class') || '');
      const s0 = sig(kids[0]);
      if (kids.filter((k) => sig(k) === s0).length > 8) {
        let seen = 0, dropped = 0;
        for (const k of kids) { if (sig(k) === s0 && ++seen > 6) { k.remove(); dropped++; } }
        if (dropped) parent.appendChild(document.createComment(` …${dropped} more of the same `));
      }
    }
  }
  return out.outerHTML;
};


function simplifyNaive(out) {
  const has = (e, c) => (e.getAttribute('class') || '').split(' ').includes(c);
  const typeOf = (e, base) => { const m = (e.getAttribute('class') || '').match(new RegExp(base + '--(\\w+)-type')); return m && !['medium','small','large','tiny'].includes(m[1]) ? m[1] : ''; };
  const txt = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
  const mk = (tag, attrs = {}, kids = []) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (v !== '' && v != null && v !== false) n.setAttribute(k, v === true ? '' : v); for (const k of kids) n.append(k); return n; };
  const q = (sel) => [...out.querySelectorAll(sel)];
  const self = (sel) => (out.matches && out.matches(sel) ? [out] : []);
  // icons
  for (const i of q('i')) if (i.querySelector('svg') && !txt(i)) i.replaceWith(mk('i', { class: 'icon' }));
  for (const s of q('svg[data-icon]')) if (!s.closest('i')) s.replaceWith(mk('i', { class: 'icon' }));
  // buttons
  for (const b of q('button.n-button, button[class*=n-button]')) {
    const t = typeOf(b, 'n-button'); const extra = (b.getAttribute('class') || '').split(' ').filter(c => !c.startsWith('n-')).join(' ');
    const kids = [...(b.querySelector('.n-button__icon') ? [mk('i', { class: 'icon' })] : []), ...[...(b.querySelector('.n-button__content') || mk('span')).childNodes]];
    b.replaceWith(mk('button', { class: ['btn', t, extra].filter(Boolean).join(' '), disabled: b.hasAttribute('disabled'), 'aria-label': b.getAttribute('aria-label'), role: b.getAttribute('role') }, kids));
  }
  // inputs
  for (const n of q('.n-input-number')) { const i = n.querySelector('input'); n.replaceWith(mk('input', { type: 'number', value: i?.getAttribute('value'), placeholder: i?.getAttribute('placeholder') })); }
  for (const n of q('.n-input')) { const i = n.querySelector('input,textarea'); if (!i) continue; const pw = q('input').length; n.replaceWith(mk(i.tagName.toLowerCase(), { type: i.getAttribute('type'), value: i.getAttribute('value'), placeholder: i.getAttribute('placeholder'), role: i.getAttribute('role') })); }
  for (const n of q('.n-checkbox')) n.replaceWith(mk('label', { class: 'checkbox' }, [mk('input', { type: 'checkbox', checked: has(n, 'n-checkbox--checked'), 'aria-label': n.getAttribute('aria-label') }), txt(n)]));
  for (const n of q('.n-switch')) n.replaceWith(mk('input', { type: 'checkbox', role: 'switch', checked: has(n, 'n-switch--active') }));
  for (const n of q('.n-radio-group')) { n.replaceWith(mk('fieldset', { class: 'radio-group' }, [...n.querySelectorAll('.n-radio, .n-radio-button')].map(r => mk('label', {}, [mk('input', { type: 'radio', checked: has(r, 'n-radio--checked') || has(r, 'n-radio-button--checked') }), txt(r)])))); }
  for (const n of q('.n-radio')) n.replaceWith(mk('label', {}, [mk('input', { type: 'radio', checked: has(n, 'n-radio--checked') }), txt(n)]));
  for (const n of q('.n-select, .n-base-selection')) { if (!n.isConnected) continue; const v = n.querySelector('.n-base-selection-input__content, .n-base-selection-label'); const ph = n.querySelector('.n-base-selection-placeholder'); n.replaceWith(mk('select', {}, [mk('option', { selected: true }, [v ? txt(v) : (ph ? txt(ph) : '')])])); }
  for (const n of q('.n-color-picker')) n.replaceWith(mk('input', { type: 'color', value: txt(n) }));
  for (const n of q('.n-slider')) n.replaceWith(mk('input', { type: 'range' }));
  // form items
  for (const n of q('.n-form-item-label')) n.replaceWith(mk('label', {}, [txt(n).replace(/\\s*\\*$/, '')]));
  for (const n of q('.n-form-item')) n.replaceWith(mk('div', { class: 'field' }, [...n.childNodes]));
  // alerts, cards, dialogs, tabs
  for (const n of q('.n-alert')) { const t = (n.getAttribute('class') || '').match(/n-alert--(info|success|warning|error)-type/); const title = n.querySelector('.n-alert-body__title'); const body = n.querySelector('.n-alert-body__content'); n.replaceWith(mk('div', { class: 'alert' + (t ? ' ' + t[1] : ''), role: 'alert' }, [...(title ? [mk('strong', {}, [txt(title)])] : []), ...(body ? [...body.childNodes] : [])])); }
  for (const n of q('.n-card')) { const extra = (n.getAttribute('class') || '').split(' ').filter(c => !c.startsWith('n-')).join(' '); const h = n.querySelector('.n-card-header'); const c = n.querySelector('.n-card-content, .n-card__content'); const f = n.querySelector('.n-card__footer, .n-card__action'); n.replaceWith(mk('section', { class: ['card', extra].filter(Boolean).join(' ') }, [...(h ? [mk('header', {}, [...h.childNodes])] : []), ...(c ? [...c.childNodes] : []), ...(f ? [mk('footer', {}, [...f.childNodes])] : [])])); }
  for (const n of [...q('.n-dialog'), ...self('.n-dialog')]) { const t = n.querySelector('.n-dialog__title'); if (t) t.replaceWith(mk('h2', {}, [txt(t)])); }
  for (const n of q('.n-tabs-tab')) n.replaceWith(mk('button', { role: 'tab', 'aria-selected': has(n, 'n-tabs-tab--active') ? 'true' : null }, [txt(n)]));
  for (const n of q('.n-tag')) n.replaceWith(mk('span', { class: 'tag' }, [txt(n)]));
  for (const n of q('.n-divider')) n.replaceWith(mk('hr'));
  for (const n of q('.n-collapse-item__header')) n.replaceWith(mk('summary', {}, [txt(n)]));
  for (const n of q('.n-dropdown-option')) n.replaceWith(mk('button', { role: 'menuitem' }, [txt(n)]));
  // strip remaining n-* classes (keep a few semantic ones)
  const KEEPN = /^(n-dialog|n-modal|n-drawer|n-dropdown-menu|n-popover|n-collapse|n-tabs|n-data-table|n-list|n-upload|n-steps|n-empty|n-pagination|n-menu|n-layout-sider)$/;
  for (const e of [out, ...out.querySelectorAll('[class]')]) {
    const c = (e.getAttribute('class') || '').split(' ').filter(k => !k.startsWith('n-') || KEEPN.test(k)).filter(k => !/^router-link/.test(k) || k === 'router-link-active').join(' ');
    if (c) e.setAttribute('class', c); else e.removeAttribute('class');
  }
  for (const e of out.querySelectorAll('[role=none],[role=img]')) e.removeAttribute('role');
}
const SIMPLIFY = simplifyNaive.toString();

async function snap(name, url, { wait = 1500, sel = '#app', before } = {}) {
  if (url) await p.goto(BASE + url, { waitUntil: 'networkidle' }).catch(() => {});
  await p.waitForTimeout(wait);
  if (before) await before();
  const body = await p.evaluate(compress, [sel, SIMPLIFY]);
  const overlay = sel === '#app' ? await p.evaluate(() => {
    // naive-ui portals modals/drawers/menus outside #app
    const c = document.querySelector('.n-modal-container, .n-drawer-container, .v-binder-follower-container');
    return c && c.textContent.trim() ? true : false;
  }) : false;
  let extra = '';
  if (overlay) extra = await p.evaluate(compress, ['body > .n-modal-container, body > .n-drawer-container', SIMPLIFY]);
  const html = `<!-- page: ${name} | route: ${p.url().replace(BASE, '')} | 1440x900 render, scripts/styles stripped -->\n${body}${extra ? '\n<!-- overlay -->\n' + extra : ''}\n`;
  fs.writeFileSync(`${OUT}/${name}.html`, html);
  console.log(name, html.length, p.url().replace(BASE, ''));
}

async function modal(name, modalSel = '.n-modal-container, .n-drawer-container, .v-binder-follower-container .n-dropdown-menu, .v-binder-follower-container .n-popover') {
  await p.waitForTimeout(800);
  const ok = await p.evaluate(() => {
    document.querySelectorAll('[data-cap]').forEach((e) => e.removeAttribute('data-cap'));
    const c = [...document.querySelectorAll('.n-modal-container, .n-drawer-container, .v-binder-follower-container')]
      .filter((e) => e.textContent.trim() && e.getBoundingClientRect && [...e.querySelectorAll('*')].some((x) => x.getBoundingClientRect().width > 0));
    const last = c[c.length - 1]; if (last) last.setAttribute('data-cap', ''); return !!last;
  });
  if (!ok) { console.log('  no overlay for', name); return; }
  const html = await p.evaluate(compress, ['[data-cap]', SIMPLIFY]);
  fs.writeFileSync(`${OUT}/${name}.html`, `<!-- modal: ${name} | opened from ${p.url().replace(BASE, '')} -->\n${html}\n`);
  console.log(name, html.length);
}


// mock plans API (needs backend otherwise)
await ctx.route('**/payments/plans', (r) => r.fulfill({ json: { publishableKey: 'pk_x', plans: [
  { price: 499, period: 'monthly', tierId: 1, currency: 'eur', nickname: 'pro', name: 'Pro', productId: 'p1', planId: 'm1', limits: { grids: 200, custom_words: 5000, word_lists: 10, max_list_size: 20000 } },
  { price: 4990, period: 'yearly', tierId: 1, currency: 'eur', nickname: 'pro', name: 'Pro', productId: 'p1', planId: 'y1', limits: { grids: 200, custom_words: 5000, word_lists: 10, max_list_size: 20000 } },
  { price: 999, period: 'monthly', tierId: 2, currency: 'eur', nickname: 'team', name: 'Équipe', productId: 'p2', planId: 'm2', limits: { grids: 1000, custom_words: 50000, word_lists: 50, max_list_size: 100000 } },
  { price: 9990, period: 'yearly', tierId: 2, currency: 'eur', nickname: 'team', name: 'Équipe', productId: 'p2', planId: 'y2', limits: { grids: 1000, custom_words: 50000, word_lists: 50, max_list_size: 100000 } },
] } }));

const tryClick = async (loc, label) => { try { await loc.first().click({ timeout: 4000 }); await p.waitForTimeout(700); return true; } catch { console.log('  (could not click', label + ')'); return false; } };
const closeOverlays = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.mouse.click(5, 895); await p.waitForTimeout(300); };

// ---- logged-out pages
await p.goto(BASE + '/login');
for (const [n, u] of [['home', '/'], ['auth-login', '/login'], ['auth-register', '/register'], ['auth-password-reset', '/passwordreset'],
  ['auth-sent-email', '/sentemail/abc'], ['changelog', '/changelog']]) {
  await snap(n, u);
}
await p.goto(BASE + '/login'); await p.waitForTimeout(800);
await tryClick(p.locator('.forgot-password'), 'forgot');
await snap('auth-login-forgot-password', null);
await snap('subscribe-plans', '/subscribe', { wait: 2500 });
if (await tryClick(p.getByRole('button', { name: /Sélectionner|Choisir|Select|plans\.select/ }).nth(1), 'plan select')) await snap('subscribe-confirm', null);

// ---- local mode + seed data
await p.evaluate(() => localStorage.setItem('db-mode', 'idb'));
await p.goto(BASE + '/grids', { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);
await snap('grids-empty', null);
for (const [i, t] of ['Grille du dimanche', 'Spécial vacances', 'Thème cuisine', 'Défi expert'].entries()) {
  await p.getByRole('button', { name: /Nouvelle grille/ }).first().click();
  await p.waitForTimeout(600);
  await p.getByPlaceholder('Nouvelle grille').fill(t);
  if (i === 0) await modal('modal-new-grid');
  await p.locator('.n-modal').getByRole('button', { name: 'Créer' }).click();
  await p.waitForTimeout(2500);
}
// partially / fully fill some grids through the editor
const gridLinks = await p.locator('a.list-card-thumb').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
console.log('grids', gridLinks);
await p.evaluate(async (gl) => {
  const { api } = await import('/src/api/index.ts');
  const L = 'ESARINTULOMDPCGBVHFQ';
  for (const [k, frac] of [[0, 1], [1, 0.55], [2, 0.15]]) {
    const id = gl[k].split('/')[2];
    const st = await api.db.getGrid(id);
    let n = 0;
    for (const row of st.cells) for (const c of row) {
      if (c.definition) { if (k === 0) c.text = 'Définition ' + (++n); continue; }
      if (Math.random() < frac) c.text = L[Math.floor(Math.random() * L.length * Math.random())];
    }
    await api.db.pushGrid(st);
  }
}, gridLinks).catch((e) => console.log('letter seed failed', e.message));

// book with grids
await p.goto(BASE + '/books', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
await snap('books-empty', null);
await tryClick(p.getByRole('button', { name: /Nouveau livre/ }), 'new book');
await p.waitForTimeout(1200);
const bookId = await p.evaluate(async (gl) => {
  const { api } = await import('/src/api/index.ts');
  const books = await api.db.getBooks();
  const bk = books[0]; if (!bk) return null;
  bk.title = 'Recueil hiver 2026'; await api.db.updateBook(bk);
  for (const h of gl.slice(0, 3)) await api.pushGridToBook(bk.id, h.split('/')[2]);
  return bk.id;
}, gridLinks).catch((e) => { console.log('book seed failed', e.message); return null; });
console.log('book', bookId);

// ---- list pages + their menus/modals
await snap('grids', '/grids', { wait: 2500 });
if (await tryClick(p.locator('[role=modal-options-button]'), 'grid options')) { await modal('modal-grid-options'); await closeOverlays(); }
if (await tryClick(p.getByRole('button', { name: 'Imprimer' }), 'print')) { await modal('modal-print-export'); await closeOverlays(); }
if (await tryClick(p.getByRole('button', { name: 'Upload grilles' }), 'upload')) { await modal('modal-upload'); await closeOverlays(); }
if (await tryClick(p.getByRole('button', { name: /Importer une grille/ }), 'import')) { await modal('modal-import-grid'); await closeOverlays(); }
await p.goto(BASE + '/grids', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
await tryClick(p.locator('.list-card .checkbox, .list-card [role=checkbox]'), 'select');
if (await tryClick(p.getByRole('button', { name: /Copier/ }), 'copy')) { await modal('modal-copy-grids'); await closeOverlays(); }
if (await tryClick(p.getByRole('button', { name: 'Plus de liens' }), 'more links')) { await modal('menu-more-links'); await closeOverlays(); }
if (await tryClick(p.getByRole('button', { name: 'Français' }), 'lang')) { await modal('menu-language'); await closeOverlays(); }

await snap('books', '/books');
if (await tryClick(p.locator('[role=modal-options-button]'), 'book options')) { await modal('modal-book-options'); await closeOverlays(); }
if (bookId) await snap('book-detail', `/book/${bookId}`, { wait: 2500 });
await snap('styles', '/styles');
if (await tryClick(p.locator('[role=modal-options-button]'), 'style options')) { await modal('modal-style-options'); await closeOverlays(); }
await snap('style-editor-grid', '/styles/default', { wait: 2500 });
await snap('style-editor-solutions', '/styles/solution', { wait: 2500 });
if (bookId) await snap('solutions-editor', `/solutions/${gridLinks[0].split('/')[2]}/${bookId}`, { wait: 2500 });
for (const [n, u] of [['words', '/words'], ['fonts', '/fonts'], ['profile', '/profile'], ['groups', '/groups']]) {
  await snap(n, u, { wait: 2000 });
}
await b.close();
