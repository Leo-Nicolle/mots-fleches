# Page snapshots for the redesign

Static, script-free HTML of every page that isn't the editor, made for Claude Design so it can redesign
them in the same style as the new editor (canvas "MotsFlex — refonte de l'éditeur").

Each file is the **rendered DOM** of the live app (1440×900, French, local mode, seeded with 4 grids,
1 book), then compressed:

- no JS, CSS, inline styles or Vue attributes; the app's own class names are kept as hints;
- naive-ui widgets turned into plain tags: `<button class="btn primary">`, `<input>`, `<select>`,
  `<label class="checkbox">`, `<div class="field"><label>…</label><input></div>`,
  `<section class="card">`, `<div class="alert info">`, `<button role="tab">`;
- `<i class="icon"></i>` = an icon (which one is not recorded);
- `<svg data-figure="grid render WxH">` = a rendered crossword grid / thumbnail at that size;
- `<header data-include="_site-header.html">` = the shared dark top bar (already restyled), stored once;
- long runs of identical rows are cut to 6, with a `<!-- …N more of the same -->` comment.

`_all-pages.html` concatenates everything (tokens + every file) for a single upload.

## Already restyled (keep, use as reference)
- Site header (`_site-header*.html`), list pages `grids`, `book-detail`, `books`, `styles` (card grid,
  filter chips, status badges). Their **toolbars still hold old naive-ui buttons** (Copier, Imprimer,
  Export SVG, Télécharger, Upload, Importer) and the book page still shows an old Options/Styles block.
- The editor itself is not here: the design canvas already covers it.

## To redesign
| File | Route | Notes |
|---|---|---|
| home | `/` | Landing + user manual; left table of contents. Long page, content cut. |
| auth-login, auth-login-forgot-password, auth-register, auth-password-reset, auth-sent-email | `/login` … | Logged-out card layout (`NotLoggedin.vue`). |
| subscribe-plans, subscribe-confirm | `/subscribe` | Plans + confirmation (plans mocked). **French translations are missing** (`plans.*` keys show raw). Payment step (Stripe) not captured. |
| changelog | `/changelog` | |
| profile | `/profile` | Email, pseudonym, password. |
| groups | `/groups` | Empty state only (groups need an account). |
| words | `/words` | Custom words; left tabs (second tab label is empty). |
| fonts | `/fonts` | Empty state. |
| style-editor-grid, style-editor-solutions | `/styles/:id` | Left form panel + paper preview. Print-style settings: these must keep driving the print output. |
| solutions-editor | `/solutions/:grid/:book` | Only its "no grid" warning rendered here. |
| grids-empty, books-empty | `/grids`, `/books` | Empty states. |
| modal-* | (opened from lists) | new grid, grid options, copy grids, upload, import JSON, style options. |
| menu-more-links, menu-language | header | Dropdowns. |

## Design tokens (`client/src/theme/tokens.css`)
```css
:root {
  --mf-ink: #2B0B17;
  --mf-ink-2: #6A4552;
  --mf-ink-3: #8D7F86;
  --mf-paper: #FBF5EE;
  --mf-surface: #FFFFFF;
  --mf-line: #EADCD2;
  --mf-line-strong: #D6C2B5;

  --mf-primary: #17645F;
  --mf-primary-hover: #1E7D77;
  --mf-primary-soft: #DDF1EE;

  --mf-accent: #FFCF99;
  --mf-accent-soft: #FFF1E0;
  --mf-on-accent: #7E420B;

  --mf-magenta: #D84797;
  --mf-magenta-strong: #9E1E63;
  --mf-magenta-soft: #FBE3EF;

  --mf-error: #820933;
  --mf-error-soft: #F7DDE5;
  --mf-ok: #1F7A3A;
  --mf-ok-dot: #A3F7B5;
  --mf-info: #1C5A85;
  --mf-info-soft: #9FD0F0;

  --mf-heat-high: rgba(163, 247, 181, .55);
  --mf-heat-mid: rgba(255, 207, 153, .75);
  --mf-heat-low: rgba(216, 71, 151, .30);
  --mf-heat-none: rgba(130, 9, 51, .42);

  --mf-font-ui: 'Archivo', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --mf-font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;

  --mf-radius-sm: 7px;
  --mf-radius-md: 8px;
  --mf-radius-lg: 10px;
  --mf-radius-card: 14px;

  --mf-shadow-grid: 0 1px 0 rgba(43, 11, 23, .04), 0 18px 40px -22px rgba(43, 11, 23, .35);
}
```
Fonts: Archivo (UI), JetBrains Mono (numbers, sizes, keys). List pages: centred column ≤ 1200px, no side panel.

## Regenerate
From `client/` with the dev server on port 5199 (`npm run dev -- --port 5199`):
```sh
cp ../plans/ui-rework/capture/*.mjs . && node capture.mjs /tmp/mf-cap && node post.mjs /tmp/mf-cap ../plans/ui-rework/pages; rm capture.mjs post.mjs
```
(The scripts must sit in `client/` to resolve `@playwright/test`. Rebuild `_all-pages.html` afterwards.)
