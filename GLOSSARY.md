# MotsFlex

A crossword (mots fléchés) generator: users lay out a **Grid**, place **Definition cells**, and fill the **Letter cells** with words from the **Dictionary**, optionally biased by a **Theme**.

## Language

**Grid**:
A rectangular board of **Cells**.

**Cell**:
A single square in a **Grid**. Either a **Definition cell** or a **Letter cell**.
_Avoid_: square, box

**Definition cell**:
A non-fillable cell that holds a **Clue** arrow pointing at a **Slot**.
_Avoid_: block, black cell, maze cell

**Letter cell**:
A fillable cell that holds one letter.
_Avoid_: white cell, empty cell

**Slot**:
A maximal run of adjacent **Letter cells** in one direction (horizontal or vertical) that holds one word.
_Avoid_: word position, spot, bounds

**Pattern**:
A **Slot**'s current string: a letter for each filled **Letter cell**, `*` for each empty one.
_Avoid_: template, mask

**Domain**:
For a **Slot**, the set of **Dictionary** words still consistent with its **Pattern** and crossing constraints.
_Avoid_: candidate set, options

**Dictionary**:
The normalized list of placeable words (accents stripped, uppercased), shipped per locale in `dico.txt`.
_Avoid_: lexicon, word list

**Clue**:
A crossword-style definition for a **Dictionary** word, stored in `definitions.txt`. A word that has at least one clue is a **clue-word**.
_Avoid_: definition text, hint

**Theme**:
A user-supplied concept (e.g. "animaux sauvages") used to bias which **Dictionary** words are suggested and placed.
_Avoid_: category, topic

**Theme candidate**:
A **Dictionary** word judged semantically close to the **Theme** by embedding similarity.
_Avoid_: theme word

**Theme relevance**:
Cosine similarity between a **Theme candidate**'s word vector and the **Theme** vector.
_Avoid_: theme score

**Freedom score**:
AC-3's per-word ranking: how many options a word leaves open at its crossing **Slots**.
_Avoid_: liberty score

**Full-auto**:
Automatically filling every **Letter cell** of a **Grid** via backtracking search, theme-first.
_Avoid_: autofill, finish

**Dead end**:
A fill state in which some **Slot**'s **Domain** is empty, so no word can complete it.
_Avoid_: stuck, impossible

**Backtracking**:
Undoing one or more placed words to escape a **Dead end**.

**Edit**:
A minimal change to a **Grid**: clear a **Slot**'s letters, or flip one **Cell** between **Letter cell** and **Definition cell** (a move does both at once).
_Avoid_: fix, patch, change

**Solution**:
An **Edit**, or a short sequence of **Edits**, whose result has a verified complete fill.
_Avoid_: fix, answer

**Proposal**:
A **Solution** surfaced to the user, together with its evidence (the resulting fill) and its ranking.
_Avoid_: suggestion, hint

**Proof**:
The status of a failed search, and what it is allowed to claim: *dead-end* (a **Slot**'s **Domain** emptied at the start), *exhausted* (the whole search space was explored under the bounds the search ran with), or *budget* (interrupted before either). Only the first two are conclusions, and *exhausted* is only as strong as those bounds; *budget* means "couldn't tell".
_Avoid_: guarantee, certainty, unsolvable

**Deep tier**:
A search that explores the whole fill space instead of a bounded part of it, so its failures are conclusions rather than guesses. It answers only where a verdict is required; the interactive path stays bounded.
_Avoid_: slow mode, exact mode

**Constraint heatmap**:
An overlay colouring each empty **Letter cell** by the size of the smallest **Domain** passing through it, so the most constrained (least flexible) cells stand out as the ones to complete first.
_Avoid_: probability heatmap
