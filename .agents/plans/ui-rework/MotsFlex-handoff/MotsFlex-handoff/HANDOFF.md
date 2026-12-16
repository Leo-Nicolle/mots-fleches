# MotsFlex — Handoff refonte de l'interface

5 décembre 2026 · source : canevas Design « MotsFlex — refonte de l'éditeur » (39 écrans, 2 pages : *Éditeur* et *Autres pages*).

## Contenu du zip

```
MotsFlex-handoff/
├── HANDOFF.md        ce document
├── index.html        sommaire cliquable de tous les écrans
└── ecrans/           39 pages HTML statiques, une par écran
```

- Chaque page est autonome : HTML + styles inline, aucune dépendance hormis Google Fonts (Archivo, JetBrains Mono, Roboto, Roboto Condensed). Hors ligne, les polices de secours s'affichent.
- Les liens fonctionnent d'un écran à l'autre (barre d'étapes, switch de mode, fil du thème, en-tête, cartes, boutons des fenêtres). Ouvrir `index.html`.
- Deux écrans ont un petit script pour montrer l'interaction clé :
  - `ThemeSuggestions.html` : survol ou focus d'un candidat (SINGE, SOLES, SERIN) → l'aperçu en filigrane se réécrit sur la grille.
  - `ThemeCompleter.html` : survol de « Compléter les 10 mots » → affiche ou masque la grille proposée.
- Les styles sont inline par construction (export de maquette). Ce n'est **pas** du code à reprendre tel quel : les valeurs servent de référence, l'implémentation passe par les tokens et les composants Vue.
- Desktop seulement : écrans en 1440 px, fenêtres en 600 px. Les pages de liste sont fluides (non testées sur téléphone), l’éditeur non (voir « Non couvert »).

## Correspondance écrans → routes

### Éditeur (`/grid/:id/:book/:step`)

| Fichier | Étape / état | Points clés |
|---|---|---|
| `RemplirMain` | Remplir · à la main | Mot en cours en grand, lettres imposées et leur mot croisé, filtres en puces, liste de mots avec phrase + jauge, survol = aperçu vert, heatmap en voile |
| `RemplirVide` | Remplir · grille vide | Heatmap toute verte, trois portes : thème, ligne 1, tout remplir. Flèches déjà cochée (structure posée) |
| `RemplirBloque` | Remplir · colonne impossible | Lettres jouables par position (0 en position 3), cause en une phrase, trois issues dont « Laisser le solveur reprendre » en principal |
| `ThemeTheme` | Par thème · 1 Thème | Champ unique à puces, portée (212 / 38), exemples, mots déjà placés verrouillés |
| `ThemeSuggestions` | Par thème · 2 Suggestions | Case recommandée, 3 candidats avec « N suites » + phrase, hors thème en lien, aperçu en filigrane (interactif) |
| `ThemeCompleter` | Par thème · 3 Compléter | Constat, mots placés en puces verrouillées, « Compléter les 10 mots », cases restantes hachurées, filigrane au survol |
| `Fleches` | Flèches | Case G0 entourée, pastilles 28 px sur ses bords, une carte par sortie (tout droit / coudée / aucune), encart « 2 cases sans flèche » |
| `Definitions` | Définitions | « Définition 8 / 14 », champ 19 px, aides Couper / Séparer, aperçu à taille d'impression, liste complète pour la passe au Tab |
| `Verifier` | Vérifier | Point bloquant déplié (colonne 7) avec cause et issues, autres points en liste, export toujours permis |
| `Exporter` | Exporter | Écran, pas modale : avertissement, contenu à cocher, format, PDF principal + SVG |

### Autres pages

| Fichier | Route | Remplace |
|---|---|---|
| `Main` | `/grids` | grids (barre d'outils refaite) |
| `GrillesVide` | `/grids` (0 grille) | grids-empty |
| `Livres`, `LivresVide` | `/books` | books, books-empty |
| `Livre` | `/book/:id` | book-detail (bloc Options/Styles supprimé) |
| `Styles` | `/styles` | styles |
| `StyleGrille`, `StyleSolutions` | `/styles/:id` | style-editor-grid, style-editor-solutions |
| `SolutionsSansGrille` | `/solutions/:grid/:book` | solutions-editor (avertissement « pas de grille ») |
| `Mots` | `/words` | words |
| `Polices` | `/fonts` | fonts |
| `Groupes` | `/groups` | groups |
| `Accueil` | `/` | home (landing + manuel) |
| `Nouveautes` | `/changelog` | changelog |
| `Menus` | (en-tête) | menu-more-links, menu-language |
| `Connexion` | `/login` | auth-login |
| `MotDePasseOublie` | `/login` (oubli) | auth-login-forgot-password |
| `Inscription` | `/register` | auth-register |
| `EmailEnvoye` | `/sentemail/:id` | auth-sent-email |
| `NouveauMotDePasse` | `/passwordreset` | auth-password-reset |
| `Profil` | `/profile` | profile |
| `Offres`, `OffreConfirmation` | `/subscribe` | subscribe-plans, subscribe-confirm |
| `NouvelleGrille` | fenêtre | modal-new-grid |
| `OptionsGrille` | fenêtre | modal-grid-options |
| `CopierGrilles` | fenêtre | modal-copy-grids |
| `ImporterFichiers`, `ImporterJSON` | fenêtre à onglets | modal-upload **et** modal-import-grid (fusionnées) |
| `OptionsStyle` | fenêtre | modal-style-options |

## Tokens

Les maquettes n'utilisent que les tokens de `client/src/theme/tokens.css`, plus quelques valeurs à ajouter :

| Valeur | Usage | Token proposé |
|---|---|---|
| `#9FD0F0` + `rgba(159,208,240,.75 / .55)` | lettre imposée, cases que la flèche alimente | existe : `--mf-info-soft` ; ajouter `--mf-veil-cross`, `--mf-veil-target` |
| `rgba(47,156,149,.16)` | voile du slot en cours | `--mf-veil-slot` |
| `rgba(216,71,151,.13)` | voile des mots du thème placés | `--mf-veil-theme` |
| `rgba(255,207,153,.85)` | colonne impossible (voile) | `--mf-veil-blocked` |
| `repeating-linear-gradient(135deg, rgba(43,11,23,.10) 0 2px, transparent 2px 9px)` | hachures « reste à compléter » | `--mf-hatch` |
| `#DDFBE4` / `#0E4A22` | fond et texte « succès » (badge Prête, JSON valide) | `--mf-ok-soft`, `--mf-on-ok` |
| `#E3F1FB` | fond du badge « Définitions » | `--mf-info-softer` |
| `#EFE6DC` | fond derrière une feuille de papier (aperçus Exporter, Styles) | `--mf-desk` |
| `#B7A5AC` | texte de contrôle désactivé | `--mf-ink-disabled` |
| `rgba(43,11,23,.38)` | voile derrière une fenêtre | `--mf-scrim` |

Heatmap : `--mf-heat-high / mid / low / none` tels quels.

**Règle intangible** : la grille de l'auteur (fond des cases, traits, police, flèches) vient de son style d'impression : Roboto, cases définitions `#ccc`, traits et flèches noirs dans les maquettes. L'éditeur ne la repeint jamais : tout ce qui est couleur d'éditeur est un **voile translucide** posé par-dessus, ou une lettre d'aperçu dans une couche séparée.

Typographie : Archivo pour l'interface, JetBrains Mono pour les mots, lettres, tailles, compteurs et touches. Dans la grille : Roboto pour les lettres, Roboto Condensed pour les définitions, ou ce que dit le style.

## Composants récurrents

| Composant | Mesures / règles |
|---|---|
| En-tête du site | 56 px, fond `--mf-ink`. Logo, pills Grilles / Livres / Styles / Mots, bouton « Plus » (⋯), fil d'Ariane après un séparateur. À droite : état d'enregistrement, langue, « Se connecter » en accent (ou avatar une fois connecté) |
| En-tête de l'éditeur | 56 px : retour « Mes grilles », titre, taille en mono, « enregistré », présence des collaborateurs (pastilles + « Margaux est en colonne 4 »), Aide, Exporter en accent |
| Barre d'étapes | 64 px, 5 segments cliquables : numéro, nom, compteur mono calculé depuis la grille. Actif = fond blanc + soulignement 3 px `--mf-primary`. Fait = pastille verte cochée. Alerte sous le compteur (« 1 colonne impossible ») |
| Panneau de l'éditeur | 372 px à droite, padding 22 / 24, ne défile jamais. Titre « Étape N · compteur » + nom de l'étape |
| Switch À la main / Par thème | contrôle segmenté, hauteur 34 px dans un rail de 3 px |
| Fil du thème | 3 segments Thème › Suggestions › Compléter, sous-titre d'état, coche quand franchi, segment actif en magenta doux |
| Raccourcis | `<kbd>` 22 px de haut, 2 ou 3 au plus, sous la grille avec le zoom |
| Boutons | principal 44 px `--mf-primary` texte blanc ; secondaire 40 px blanc + bordure `--mf-line-strong` ; un seul principal par panneau ou fenêtre |
| Puces de filtre | 30 px (panneau) ou 36 px (listes), état pressé avec coche |
| Carte de grille | vignette 176 px sur fond papier, case à cocher 32 px en haut à droite, roue dentée → options, badge d'étape, détail, barre de progression, date. Sélectionnée = anneau 2 px `--mf-primary` |
| Barre de sélection | apparaît au-dessus des cartes dès qu'une carte est cochée : « N sélectionnées », Copier dans un livre, Imprimer, SVG, Télécharger (.json), Supprimer, ✕ |
| État vide | cadre pointillé, titre, une phrase, 1 à 3 actions. Pour Grilles : trois « portes » (nouvelle grille, thème, import) |
| Fenêtre | 600 px, rayon 16, en-tête titre + ✕, pied sur fond papier avec actions alignées à droite |
| Formulaire de style | sections repliables (`<details>`) avec résumé mono des valeurs ; lignes libellé à gauche, contrôle à droite, 40 px |

## Principes à faire survivre

1. **L'état de la grille est la navigation** : les compteurs de la barre d'étapes sont calculés ; une étape est cochée quand la grille le dit.
2. **Un panneau, une tâche**, sans défilement.
3. **La grille de l'auteur n'est jamais repeinte** (voiles uniquement).
4. **Les chiffres du solveur sont dits en français** : « laisse 2 croisements ouverts », « 64 suites », « ferme 1 croisement ».
5. **Une impasse nomme sa cause et ses issues.**
6. **Le clavier d'abord** sur les gestes répétés.
7. **Ce qu'on affiche, on en est sûr** : le filigrane n'écrit que les lettres sur lesquelles toutes les complétions s'accordent.
8. **Accessibilité** : vrais `<button>`, `<a>`, `<input>` + `<label>`, cibles ≥ 28 px sur la grille (44 px ailleurs), texte ≥ 4,5:1, couleurs distinctes aussi en luminosité.

### Sens des couleurs dans l'éditeur

| Sens | Couleur |
|---|---|
| Action, en cours, marge | `--mf-primary` (verdigris foncé), heatmap haute en vert clair |
| Thème | `--mf-magenta` / `-strong` / `-soft` |
| Ça se resserre, bloqué | `--mf-accent` (abricot) / `--mf-on-accent` |
| Erreur, plus rien | `--mf-error` (amarante) |
| Croisement, cible | `--mf-info-soft` (bleu glacier) |

## Décisions UX des autres pages

- **Mes grilles / Livre** : les boutons Copier, Imprimer, Export SVG, Télécharger, Upload, Importer JSON sortent de la barre d'outils. Il reste « Importer » et « Nouvelle grille » ; tout ce qui agit sur des grilles passe dans la barre de sélection. L'alerte de compte devient un bandeau qu'on peut masquer.
- **Livre** : réglages en une ligne (style des grilles, style des solutions, chacun avec « Modifier »). Cartes numérotées dans l'ordre d'impression, réordonnables par glisser. « Exporter le livre » en principal.
- **Styles** : un seul éditeur avec un sélecteur Page de grille / Page de solutions. Aperçu sur une **vraie** grille choisie dans une liste, avec bascule Grille vide / Avec lettres, à la place des champs Lignes × Colonnes. Champs renommés : « Taille des lignes » → « Épaisseur des traits », « Taille des bordures » → « Épaisseur du cadre », « Solutions » → « Lettres », « Epaisseur » → « Graisse ». Tous les champs d'impression d'origine sont conservés.
- **Connexion** : un seul bouton principal ; « Continuer sans compte » séparé, avec sa conséquence ; « Oublié ? » à côté du libellé du mot de passe.
- **Importer** : une fenêtre, deux onglets (Fichiers / Coller du JSON) ; l'onglet JSON valide le contenu avant import.
- **Copier dans un livre** : Copier ou Déplacer expliqués, « + Nouveau livre » dans la liste.
- **Menu Plus** : ne répète plus Grilles / Livres / Styles ; groupes Bibliothèque (Mots, Polices, Groupes), Aide (Manuel, Nouveautés), Projet (GitHub, Soutenir). Mots monte dans la barre principale.
- **Offres** : traduites (les clés `plans.*` brutes disparaissent), offre actuelle signalée, Pro mise en avant.
- **Accueil** : héros avec une grille réelle, parcours en 5 étapes reliées à l'éditeur, manuel réécrit avec le vocabulaire du nouvel éditeur (heatmap à la place de « mode Probabilités », thème, tableau des raccourcis), sommaire à gauche.
- **Nouveautés** : traduites en français, en frise chronologique.

## À valider (hypothèses de la maquette)

**Comportements supposés**
- *Regénérer* (Options de la grille) : décrit comme un nouveau tirage aléatoire des cases définitions qui efface lettres et définitions.
- *Options de la grille* : enregistrement automatique (l'ancienne fenêtre n'avait pas de bouton Valider).
- *Nouvelle grille* : « Ranger dans un livre » et les tailles prédéfinies (8 × 6, 10 × 10, 13 × 9) sont des ajouts.
- *Copier dans un livre* : le mode « Déplacer » suppose que le sélecteur Mode de l'ancienne fenêtre proposait Copier / Déplacer.
- *Mots* : « Listes de mots » est le libellé donné au second onglet, vide dans l'existant ; aucun contenu derrière.
- *Groupes* : décrit comme le partage de grilles et livres entre auteurs ; lien avec la collaboration temps réel à confirmer.
- *Raccourcis* : `Espace` ne change plus de mode de suggestion (les modes disparaissent). `RemplirVide` l'utilise pour « changer de sens », le tableau du manuel ne le liste pas : à trancher.

**Données de démo**
- Prix annuels inconnus : l'onglet « Annuel » des offres est vide.
- Email d'exemple `nom@exemple.fr` ; liste de « Mes mots » fictive.
- La géométrie de démo donne 33 cases lettres et 14 définitions (le brief disait 34 / 15) : les compteurs affichés suivent la grille dessinée.
- **Grille thème** : SINGE en colonne 7 impose un G en ligne 4, et le mot de 2 lettres défini en F4 devrait alors finir par G : impasse. L'aperçu de Compléter n'affiche donc que 2 lettres sûres (ELLE en ligne 5). À corriger dans la grille de démo pour une démonstration plus riche.

**Questions ouvertes du brief, tranchées en maquette**
- Mots placés quand on élargit le thème : restent verrouillés.
- Collaboration : pastilles dans l'en-tête + une ligne « X est en colonne N ».

## Non couvert

- Tablette et mobile pour l'éditeur (le panneau sous la grille ?) ; les pages de liste sont fluides mais non testées en petite largeur.
- Étape de paiement Stripe ; offre annuelle.
- Thème sombre.
- États de chargement, d'erreur réseau et de conflit de collaboration.
