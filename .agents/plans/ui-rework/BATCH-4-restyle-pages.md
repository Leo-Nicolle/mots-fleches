# Batch 4 — Restyle remaining pages to the new theme

STATUS.md item #8. These pages currently only pick up the theme colours via `n-config-provider`;
they need to match the handoff screens' layout, typography and controls.

Reference design files (all under `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/`):

| Page / route | Current file | Design file | Notes |
|---|---|---|---|
| `/` landing + manual | `views/Home.vue` | `Accueil.html` | hero with a real grid, 5-step path, rewritten manual, left TOC |
| `/changelog` | `views/Changelog.vue` | `Nouveautes.html` | French, timeline |
| `/words` | `views/Words.vue` | `Mots.html` | two tabs, "Listes de mots" |
| `/fonts` | `views/Fonts.vue` | `Polices.html` | |
| `/groups` | `views/Groups.vue` | `Groupes.html` | |
| `/profile` | `views/Profile.vue` | `Profil.html` | |
| auth (`/login`,`/register`, forgot, reset, sent) | `views/auth/*` | `Connexion.html`, `Inscription.html`, `MotDePasseOublie.html`, `NouveauMotDePasse.html`, `EmailEnvoye.html` | one primary button; "Continuer sans compte" separate; "Oublié ?" by the password label |
| `/subscribe` | `views/plans/*` | `Offres.html`, `OffreConfirmation.html` | translated `plans.*`, current plan marked, Pro highlighted |

## Shared decisions (HANDOFF "Décisions UX des autres pages")
- List pages: centred column up to 1200px, no side panel (use `layouts/Main.vue`).
- Menu Plus: never repeats Grilles/Livres/Styles; groups = Bibliothèque (Mots, Polices, Groupes),
  Aide (Manuel, Nouveautés), Projet (GitHub, Soutenir). **Mots moves into the main nav bar.**
- Connexion: single primary button, "Continuer sans compte" separated with its consequence, "Oublié ?"
  next to the password label.
- Offres: translate raw `plans.*` keys, mark the current plan, put Pro forward.
- Account alert becomes a dismissible banner.

## Acceptance
- `cd client && npm run test2` green, `npm run build:client` green, no NEW `type-check` errors.
- Each page uses theme tokens + the recurring components (header pills, chips, `.mf-btn`, `kbd`) per
  `HANDOFF.md` "Composants récurrents". Real buttons/inputs/labels; targets ≥ 44px.
- i18n keys added for any new labels, in fr/en/es (French from the screens).

## Report back
Files changed per page, nav changes, new i18n keys, and the three commands' pass/fail.
