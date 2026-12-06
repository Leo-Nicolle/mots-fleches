### 06/12/2026

The groundwork for clues beyond French:

- Work per language instead of French only: a clue now carries the word forms of its own dictionary, and the French, Spanish and English dictionaries each ship one.
- Rebuild the clues of a dictionary from licensed sources — Wiktionary for Spanish, a published crossword corpus for English — and let a model write the clues no source has, so a rebuilt dictionary no longer has words with no clue at all.
- Record where the clues of each dictionary file come from, with a data attribution note.

### 05/12/2026

Rebuilt editor, from filling to export:

- Split the editor into five steps — Fill, Arrows, Clues, Check, Export — with a progress count for the letters, the arrows and the clues.
- Filling by hand shows the words that fit a cell, the letters still playable under each cell, and a pale preview of a candidate on the grid.
- When a slot takes no word anymore, the editor explains why (no word of that length, no word spelled like this) and offers checked ways out: change a word, turn a cell into a clue cell, or add a word to the dictionary.
- Written clues follow their arrow to the cell it points at, a clue cell can cut one long word into two answers, and words with spaces or hyphens are drawn with thicker word walls.
- Write clues inline, with suggestions, previous/next navigation and a preview of the cell as it will print.
- Check the grid against the dictionary, and export anyway: unsolved points are listed but never block the PDF.
- Choose the paper size at export (A4 portrait, A4 landscape, A5 or custom) next to the solutions page, the word index and crop marks.
- The grid list tells whether each grid is in progress, ready or blocked, filters on that status, and lets you select several grids to copy into a book, download as JSON or delete.
- Keep accents and composed spellings in the letters, and disambiguate and inflect French clues with a part-of-speech tagger that runs in the browser.
- Added a user manual at /help, plus refreshed app icons and favicon.

### 02/04/2023

Added changelog page and added breadcrumb.

### 31/03/2023

Fixed print rendering for words index:

- Make it respect the space for pagination
- Make the last page take the least height possible

### 25/03/2023

Take account of paper size in print.

### 18/03/2023

Book fixes:

- Do not print all grids but just the ones within the book
- Take account of the selected style for printing
