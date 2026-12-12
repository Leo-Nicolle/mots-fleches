/**
 * Unit tests for the residue generator (`scripts/generate-clues.mjs`).
 *
 * What is pinned here decides whether the shipped `definitions.txt` stays
 * loadable: the residue must be *exactly* the set the runtime cannot resolve,
 * a clue must never carry the answer or break the `KEY,"clue"` format, the cache
 * must make a re-run free, and merging must be a no-op on the second run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerKey,
  STYLES,
  applyPayload,
  buildMessages,
  cacheLine,
  cachePathFor,
  chunk,
  estimateTokens,
  formatGenerated,
  isWordKey,
  mergeGenerated,
  normalizeClue,
  parseArgs,
  parseCache,
  parseGeneratedKeys,
  parseDefinedKeys,
  parseMorphoMap,
  pickSpelling,
  recoverRejected,
  retryHint,
  runPool,
  selectRedo,
  selectResidue,
  splitDico,
  systemPrompt,
  userPrompt,
  validateClue,
} from "./generate-clues.mjs";

/** A `dico.txt` of faithful spellings. */
const WORDS = ["CHAT", "CHATTE", "CHATS", "NAÎTRE", "NÉ", "À CONTRE-LUMIÈRE", "BECHEVETER"];

/** One map line per reading, as `morphalou-map.txt` stores them. */
const morpho = (form, lemma, categorie = "Nom", genre = "", nombre = "", mode = "", temps = "", personne = "") =>
  [form, lemma, categorie, genre, nombre, mode, temps, personne].join("\t");

const MAP = [
  morpho("CHATTE", "CHAT", "Nom", "féminin", "singulier"),
  morpho("CHATS", "CHAT", "Nom", "masculin", "pluriel"),
  morpho("NÉ", "NAÎTRE", "Verbe", "", "", "participle", "passé"),
].join("\n");

const DEFS = ['CHAT,"FÉLIN DOMESTIQUE"', 'NAÎTRE,"VOIR LE JOUR","VENIR AU MONDE"'].join("\n");

test("a key that is not a word is never generated", () => {
  // scraped artifacts and source fragments
  for (const key of ["FOR30", "SORRY2004", "CALL911", "ROOM222", "J3", "V1", "KSS!", "POCHETRON!"]) {
    assert.equal(isWordKey(key), false, key);
  }
  assert.equal(isWordKey("DEPITEN_DE"), false);
  assert.equal(isWordKey("CARAMBA"), true);
  assert.equal(isWordKey("ACONTRELUMIERE"), true);
  assert.equal(isWordKey("BŒUF"), true);
  // too long to be an answer, and shorter than two letters
  assert.equal(isWordKey("ACRYLONITRILEBUTADIENESTYRENE"), false);
  assert.equal(isWordKey("A"), false);
});

test("splitDico splits commas and the glued newline pairs, keeping the spelling", () => {
  assert.deepEqual(splitDico("CHAT,CHATTE\nNAÎTRE,À CONTRE-LUMIÈRE\n"), [
    "CHAT",
    "CHATTE",
    "NAÎTRE",
    "À CONTRE-LUMIÈRE",
  ]);
});

test("parseDefinedKeys folds the key, so NE and NÉ are the same key", () => {
  const keys = parseDefinedKeys('NE,"ADVERBE"\nNÉ,"PARTICIPE"\nBAD LINE\n');
  assert.deepEqual([...keys].sort(), ["NE"]);
});

test("parseMorphoMap keeps every lemma a form links to", () => {
  const map = parseMorphoMap(
    [morpho("CHATTE", "CHAT"), morpho("CHATTE", "CHATTER")].join("\n")
  );
  assert.deepEqual([...map.get("CHATTE")].sort(), ["CHAT", "CHATTER"]);
  assert.equal(parseMorphoMap("short\tline").size, 0);
});

test("selectResidue is the runtime's rule: own clue, then a defined lemma", () => {
  const { residue, stats } = selectResidue({
    words: WORDS,
    definitionsText: DEFS,
    morphoMapText: MAP,
  });
  // CHAT has its own clue; CHATTE and CHATS resolve through CHAT; NÉ through
  // NAÎTRE. What is left are the forms with neither.
  assert.deepEqual(residue.map((entry) => entry.key).sort(), [
    "ACONTRELUMIERE",
    "BECHEVETER",
  ]);
  assert.equal(stats.forms, 7);
  assert.equal(stats.own, 2);
  assert.equal(stats.viaLemma, 3);
  assert.equal(stats.residue, 2);
  // the faithful spelling is what a line is keyed with
  const compound = residue.find((entry) => entry.key === "ACONTRELUMIERE");
  assert.equal(compound.word, "À CONTRE-LUMIÈRE");
});

test("selectResidue skips cached words and honours --words", () => {
  const cached = new Set(["BECHEVETER"]);
  const { residue, stats } = selectResidue({
    words: WORDS,
    definitionsText: DEFS,
    morphoMapText: MAP,
    skip: cached,
  });
  assert.deepEqual(residue.map((entry) => entry.key), ["ACONTRELUMIERE"]);
  assert.equal(stats.cached, 1);

  const only = selectResidue({
    words: WORDS,
    definitionsText: DEFS,
    morphoMapText: MAP,
    only: ["becheveter"],
  });
  assert.deepEqual(only.residue.map((entry) => entry.key), ["BECHEVETER"]);
  assert.equal(only.stats.outOfScope, 1);
});

test("a locale without a map gets no lemma fallback", () => {
  const { residue, stats } = selectResidue({ words: WORDS, definitionsText: DEFS });
  assert.equal(stats.viaLemma, 0);
  assert.equal(residue.length, 5);
});

test("pickSpelling prefers the accented spelling, then the source order", () => {
  assert.equal(pickSpelling(["COTE", "CÔTE", "COTÉ"]), "CÔTE");
  assert.equal(pickSpelling(["DECHIFFRE", "DÉCHIFFRÉ"]), "DÉCHIFFRÉ");
  assert.equal(pickSpelling(["CHAT"]), "CHAT");
});

test("normalizeClue strips only what a file line cannot take", () => {
  assert.equal(normalizeClue("  VOIR   LE JOUR. "), "VOIR LE JOUR");
  assert.equal(normalizeClue("« À PEU PRÈS »"), "À PEU PRÈS");
  assert.equal(normalizeClue('"FÉLIN"'), "FÉLIN");
  // an inner period that is not the final one is kept
  assert.equal(normalizeClue("C. À D. ESTIMER"), "C. À D. ESTIMER");
});

test("validateClue rejects what breaks the format or leaks the answer", () => {
  const answer = { key: "ABALOURDIR", maxLen: 32 };
  assert.equal(validateClue("RENDRE LOURDAUD", answer), null);
  assert.equal(validateClue("RENDRE LOURDAUD.", answer), null); // normalised first
  assert.equal(validateClue("", answer), "empty");
  assert.equal(validateClue("   ", answer), "empty");
  assert.equal(validateClue('DIRE "ABALOURDIR"', answer), "quotes");
  assert.equal(validateClue("TROP LONG ".repeat(6), answer), "too long");
  assert.equal(validateClue("RIEN", answer), "too short");
  // a trailing full stop goes, so this one normalises to nothing
  assert.equal(validateClue("     ...     ", answer), "empty");
  assert.equal(validateClue("____ __", answer), "no letters");
  assert.equal(validateClue("ABALOURDIR", answer), "is the answer");
  assert.equal(validateClue("S'ABALOURDIR VITE", answer), "contains the answer");
  // the same root, one step removed
  assert.equal(validateClue("DEVENU ABALOURDI", answer), "contains a form of the answer");
  // "" is a substring of everything: a short answer only matches whole words
  assert.equal(validateClue("BEAUCOUP DE MONDE", { key: "EAU" }), null);
});

test("applyPayload keeps the usable clues and reports exactly what it dropped", () => {
  const batch = [
    { key: "ABALOURDIR", word: "ABALOURDIR" },
    { key: "ACONTRELUMIERE", word: "À CONTRE-LUMIÈRE" },
  ];
  const value = {
    definitions: [
      {
        word: "abalourdir", // folds onto the answer, accents are not trusted
        clues: ["RENDRE LOURDAUD", "RENDRE LOURDAUD.", "TROP LONG ".repeat(6), "ABALOURDIR"],
      },
      { word: "À CONTRE-LUMIÈRE", clues: ["LUMIÈRE OPPOSÉE", "JOUR VENU D'EN FACE", "TROISIÈME"] },
      { word: "CHAT", clues: ["FÉLIN"] }, // not in the batch
    ],
  };
  const { accepted, rejected, missing, unknown } = applyPayload({
    value,
    batch,
    maxClues: 2,
    maxLen: 32,
  });
  assert.deepEqual(accepted.get("ABALOURDIR"), ["RENDRE LOURDAUD"]);
  // at most --max-clues, in the model's order
  assert.deepEqual(accepted.get("ACONTRELUMIERE"), ["LUMIÈRE OPPOSÉE", "JOUR VENU D'EN FACE"]);
  assert.deepEqual(missing, []);
  assert.deepEqual(unknown, ["CHAT"]);
  assert.deepEqual(
    rejected.map((item) => item.reason).sort(),
    ["is the answer", "too long"],
  );
});

test("the echo of the answer is folded after its punctuation is cleaned", () => {
  assert.equal(answerKey("« BÊCHEVETER »"), "BECHEVETER");
  assert.equal(answerKey("- BECHEVETER:"), "BECHEVETER");
  assert.equal(answerKey("À CONTRE-LUMIÈRE"), "ACONTRELUMIERE");
  const batch = [{ key: "BECHEVETER", word: "BÊCHEVETER" }];
  const { accepted } = applyPayload({
    value: { definitions: [{ word: "« BÊCHEVETER »", clues: ["PAÎTRE L'HERBE"] }] },
    batch,
    maxClues: 2,
    maxLen: 32,
  });
  assert.deepEqual(accepted.get("BECHEVETER"), ["PAÎTRE L'HERBE"]);
});

test("applyPayload leaves a word out when every clue it got was rejected", () => {
  const batch = [{ key: "BECHEVETER", word: "BECHEVETER" }];
  const { accepted, missing, rejected } = applyPayload({
    value: { definitions: [{ word: "BECHEVETER", clues: ["BECHEVETER"] }] },
    batch,
    maxClues: 2,
    maxLen: 32,
  });
  assert.equal(accepted.size, 0);
  assert.deepEqual(missing, ["BECHEVETER"]);
  assert.equal(rejected[0].reason, "is the answer");
});

test("applyPayload tolerates the aliases a model may use for the keys", () => {
  const batch = [{ key: "BECHEVETER", word: "BECHEVETER" }];
  assert.equal(
    applyPayload({ value: { words: [{ word: "BECHEVETER", clues: "PAÎTRE L'HERBE" }] }, batch, maxClues: 2, maxLen: 32 })
      .accepted.get("BECHEVETER")[0],
    "PAÎTRE L'HERBE",
  );
  assert.equal(
    applyPayload({ value: [{ word: "BECHEVETER", clues: ["PAÎTRE L'HERBE"] }], batch, maxClues: 2, maxLen: 32 })
      .accepted.size,
    1,
  );
  assert.equal(applyPayload({ value: { nope: 1 }, batch }).accepted.size, 0);
});

test("the prompt carries the limits, the register and the word list", () => {
  const messages = buildMessages({
    locale: "fr-fr",
    words: ["BECHEVETER", "AARONIDE"],
    maxClues: 3,
    maxLen: 24,
  });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "system");
  const prompt = messages[0].content;
  assert.match(prompt, /mots fléchés/);
  assert.match(prompt, /24 caractères au plus/);
  assert.match(prompt, /jusqu'à 3 définitions/);
  // JSON mode needs the word "json" and an example in the prompt
  assert.match(prompt, /JSON/);
  assert.match(prompt, /"definitions"/);
  assert.match(messages[1].content, /1\. BECHEVETER\n2\. AARONIDE/);
  // the Spanish and English prompts ask for their own register
  assert.match(systemPrompt({ locale: "es-es" }), /crucigramas/);
  assert.match(systemPrompt({ locale: "en-en" }), /crossword/);
  assert.match(userPrompt({ locale: "en-en", words: ["CAT"] }), /Answer words \(1\)/);
  // the defaults come from the shipped dictionary's own clue-length spread
  assert.match(systemPrompt(), /40 caractères au plus/);
});

test("a retry pass asks for one short clue instead of repeating the same request", () => {
  const first = buildMessages({ locale: "fr-fr", words: ["BECHEVETER"], maxClues: 2, maxLen: 40 });
  const retry = buildMessages({
    locale: "fr-fr",
    words: ["BECHEVETER"],
    maxClues: 2,
    maxLen: 40,
    retry: true,
  });
  assert.equal(retry[0].content, first[0].content);
  assert.equal(retry[1].content.startsWith(first[1].content), true);
  assert.doesNotMatch(first[1].content, /UNE seule définition/);
  assert.match(retry[1].content, /UNE seule définition/);
  assert.match(retry[1].content, /40 caractères au plus/);
  assert.match(retryHint("es-es", 40), /UNA sola/);
  assert.match(retryHint("en-en", 40), /ONE/);
});

test("the answer's base word is a definition, not a leak", () => {
  // The standard French way to define a derived word: SUFFIXED → "base + type".
  // These were rejected by the first full run's rule and are all legitimate.
  assert.equal(validateClue("PETITE GRAINE OU MENUE CHOSE", { key: "GRAINETTE" }), null);
  assert.equal(validateClue("RELATIF AU CHRIST", { key: "CHRISTOLOGIQUE" }), null);
  assert.equal(validateClue("HABITANT DE CASTILLON", { key: "CASTILLONNAIS" }), null);
  assert.equal(validateClue("QUI CONCERNE LE BUDGET", { key: "BUDGETAIRE" }), null);
  assert.equal(validateClue("PAS CELUI-CI", { key: "CELUILA" }), null);
  // What must stay rejected: the answer carrying an inflectional ending (85-90 %
  // of its letters visible), and the whole answer inside a longer clue word.
  assert.equal(validateClue("DEVENU ABALOURDI", { key: "ABALOURDIR" }), "contains a form of the answer");
  // the answer spelled out inside a longer word is the same leak, reason aside
  assert.equal(validateClue("GARNIS DE POCHETRONNES", { key: "POCHETRONNE" }), "contains the answer");
  assert.equal(validateClue("MESSAGE DE CHATONS", { key: "CHAT" }), null); // < 5 letters: too many false positives
  assert.equal(validateClue("UN CHAT NOIR", { key: "CHAT" }), "contains the answer");
});

test("an earlier report is a cache of rejects the current rules may accept", () => {
  const rejected = [
    { key: "GRAINETTE", clue: "PETITE GRAINE OU MENUE CHOSE", reason: "contains a form of the answer" },
    { key: "GRAINETTE", clue: "PETITE GRAINE OU MENUE CHOSE", reason: "contains a form of the answer" },
    { key: "GRAINETTE", clue: "TROP LONG ".repeat(6), reason: "too long" },
    { key: "SOUSOFFICIER", clue: "MILITAIRE ENTRE LA TROUPE ET LES OFFICIERS", reason: "too long" },
    { key: "POCHETRONNENT", clue: "GARNISSENT D UNE POCHE", reason: "contains a form of the answer" },
    { key: "ABALOURDIR", clue: "DEVENU ABALOURDI", reason: "contains a form of the answer" },
  ];
  const entries = ["GRAINETTE", "SOUS-OFFICIER", "POCHETRONNENT", "ABALOURDIR"].map((word) => ({
    key: word.replace(/-/g, "").toUpperCase(),
    word,
  }));
  const tight = recoverRejected({ rejected, entries, maxLen: 40 });
  assert.deepEqual([...tight.keys()].sort(), ["GRAINETTE", "POCHETRONNENT"]);
  assert.deepEqual(tight.get("GRAINETTE"), ["PETITE GRAINE OU MENUE CHOSE"]);
  // widening the window re-admits the 45-character clue as well
  const wide = recoverRejected({ rejected, entries, maxLen: 48 });
  assert.deepEqual(wide.get("SOUSOFFICIER"), ["MILITAIRE ENTRE LA TROUPE ET LES OFFICIERS"]);
  // a clue that is still a leak stays out, and nothing is invented
  assert.equal(wide.has("ABALOURDIR"), false);
  // words outside the scope are ignored
  assert.equal(recoverRejected({ rejected, entries: [{ key: "CHAT", word: "CHAT" }] }).size, 0);
  assert.equal(recoverRejected({ rejected: null, entries }).size, 0);
});

test("the default length window fits what the shipped clues already are", () => {
  // 38 characters is a good French clue and must not be rejected by default
  assert.equal(validateClue("RELATIF AUX APPLICATIONS DE LA SCIENCE", { key: "TECHNOLOGIQUE" }), null);
  assert.equal(validateClue("VILLE PRINCIPALE D'UN DÉPARTEMENT", { key: "PREFECTURE" }), null);
  // a short synonym is a clue; a 4-letter one still is not
  assert.equal(validateClue("OCÉAN", { key: "MER" }), null);
  assert.equal(validateClue("EAU.", { key: "MER" }), "too short");
});

test("the playful style puts a pun in the second slot, and the flat style does not", () => {
  const flat = systemPrompt({ locale: "fr-fr" });
  const playful = systemPrompt({ locale: "fr-fr", style: "playful" });
  assert.doesNotMatch(flat, /JEU DE MOTS/);
  assert.match(playful, /1\. DÉFINITION/);
  assert.match(playful, /2\. JEU DE MOTS/);
  assert.match(playful, /AVOCAT → « IL DÉFEND LE FRUIT »/);
  assert.match(playful, /RADIS → « IL N'A PAS UN ROND »/);
  // the fallback matters: a forced pun is worse than a second definition
  assert.match(playful, /pire que pas de jeu de mots/);
  // the invariants are stated in both registers
  for (const prompt of [flat, playful]) {
    assert.match(prompt, /JAMAIS le mot-réponse/);
    assert.match(prompt, /40 caractères au plus/);
    assert.match(prompt, /"definitions"/);
  }
  // a playful clue list may be a little longer, and samples higher
  assert.ok(STYLES.playful.maxLen > STYLES.flat.maxLen);
  assert.ok(STYLES.playful.temperature > STYLES.flat.temperature);
  // a different style reaches the messages as well
  const messages = buildMessages({ locale: "fr-fr", words: ["AVOCAT"], style: "playful" });
  assert.match(messages[0].content, /JEU DE MOTS/);
});

test("each style has its own cache file, and the flat one keeps the old name", () => {
  assert.equal(cachePathFor({ cacheDir: "/c", locale: "fr-fr" }), "/c/fr-fr.jsonl");
  assert.equal(cachePathFor({ cacheDir: "/c", locale: "fr-fr", style: "flat" }), "/c/fr-fr.jsonl");
  assert.equal(cachePathFor({ cacheDir: "/c", locale: "fr-fr", style: "playful" }), "/c/fr-fr.playful.jsonl");
  // the record names its style, so two registers never mix in one file
  const record = JSON.parse(cacheLine({ key: "AVOCAT", word: "AVOCAT", clues: ["FRUIT DU BARREAU"], style: "playful" }));
  assert.equal(record.style, "playful");
  assert.equal(record.v, STYLES.playful.version);
});

test("parseCache keeps the last record, drops stale versions and invalid clues", () => {
  const text = [
    JSON.stringify({ key: "BECHEVETER", word: "BECHEVETER", clues: ["ANCIEN"], v: 1 }),
    JSON.stringify({ key: "BECHEVETER", word: "BECHEVETER", clues: ["RÉCENT"], v: 1 }),
    JSON.stringify({ key: "AARONIDE", word: "AARONIDE", clues: ["HORS SUJET"], v: 99 }),
    JSON.stringify({ key: "ABADDIR", word: "ABADDIR", clues: ["ABADDIR"], v: 1 }),
    "{not json",
    JSON.stringify({ key: "ABADIE", word: "ABADIE", clues: ["TROP LONG ".repeat(6)], v: 1 }),
  ].join("\n");
  const cache = parseCache(text, { maxLen: 32 });
  assert.deepEqual([...cache.keys()], ["BECHEVETER"]);
  assert.deepEqual(cache.get("BECHEVETER").clues, ["RÉCENT"]);
  // reading the file for another style's version keeps only that version's
  // records (and still validates their clues: "ABADDIR" is its own answer)
  assert.deepEqual([...parseCache(text, { version: 99 }).keys()], ["AARONIDE"]);
  // a lenient scan (the --redo word list) ignores the version on purpose
  assert.deepEqual([...parseCache(text, { maxLen: 1000, minLen: 1, version: null }).keys()].sort(), [
    "AARONIDE",
    "ABADIE",
    "BECHEVETER",
  ]);
});

test("mergeGenerated appends new keys only, in a stable order, and is idempotent", () => {
  const entries = [
    { key: "BECHEVETER", word: "BECHEVETER", clues: ["PAÎTRE L'HERBE"] },
    { key: "ACONTRELUMIERE", word: "À CONTRE-LUMIÈRE", clues: ["LUMIÈRE OPPOSÉE"] },
    { key: "CHAT", word: "CHAT", clues: ["FÉLIN"] }, // already defined
  ];
  const merged = mergeGenerated({ definitionsText: DEFS, entries });
  assert.equal(merged.added, 2);
  assert.equal(merged.skipped, 1);
  const lines = merged.text.trimEnd().split("\n");
  assert.equal(lines[0], 'CHAT,"FÉLIN DOMESTIQUE"');
  // sorted by folded key
  assert.equal(lines.at(-2), 'À CONTRE-LUMIÈRE,"LUMIÈRE OPPOSÉE"');
  assert.equal(lines.at(-1), "BECHEVETER,\"PAÎTRE L'HERBE\"");
  // a second run over the merged file adds nothing
  const again = mergeGenerated({ definitionsText: merged.text, entries });
  assert.equal(again.added, 0);
  assert.equal(again.text, merged.text);
  // and the entries land in the file the runtime parses
  assert.equal(formatGenerated(entries).split("\n").length, 3);
});

test("a redo replaces the lines it re-asks, and never a source line", () => {
  const entries = [
    { key: "GRAINETTE", word: "GRAINETTE", clues: ["PETITE GRAINE", "ELLE A DU GRAIN A MOUDRE"] },
  ];
  const before = [
    'CHAT,"FÉLIN DOMESTIQUE"', // a source line, never replaced
    'GRAINETTE,"PETITE GRAINE OU MENUE CHOSE"', // the line the flat run wrote
  ].join("\n");
  const merged = mergeGenerated({ definitionsText: before, entries, replace: new Set(["GRAINETTE"]) });
  assert.equal(merged.replaced, 1);
  assert.equal(merged.added, 1);
  const lines = merged.text.trimEnd().split("\n");
  assert.equal(lines[0], 'CHAT,"FÉLIN DOMESTIQUE"');
  assert.equal(lines[1], 'GRAINETTE,"PETITE GRAINE","ELLE A DU GRAIN A MOUDRE"');
  // without the replace set the same entry is skipped (the append-only default)
  const appended = mergeGenerated({ definitionsText: before, entries });
  assert.equal(appended.added, 0);
  assert.equal(appended.skipped, 1);
  assert.equal(appended.text, `${before}\n`);
});

test("a redo's word list comes from what the generator wrote, in the dictionary's spelling", () => {
  const words = ["CHAT", "CHATTE", "GRAINETTE", "À CONTRE-LUMIÈRE", "ACONTRELUMIERE_FOLD_TWIN"];
  const generated = new Set(["GRAINETTE", "ACONTRELUMIERE"]);
  const redo = selectRedo({ words, generatedKeys: generated });
  assert.deepEqual(redo.map((entry) => entry.word).sort(), ["GRAINETTE", "À CONTRE-LUMIÈRE"].sort());
  // a word already re-asked in another register is out of scope via --words only
  const only = selectRedo({ words, generatedKeys: generated, only: ["grainette"] });
  assert.deepEqual(only.map((entry) => entry.key), ["GRAINETTE"]);
  // definitions.generated.txt is the other record of what we wrote
  assert.deepEqual(
    [...parseGeneratedKeys('GRAINETTE,"PETITE GRAINE"\nCHAT,"FÉLIN"\n')].sort(),
    ["CHAT", "GRAINETTE"],
  );
});

test("chunk and estimateTokens are the plain arithmetic the run relies on", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 4), []);
  const estimate = estimateTokens(124_701, { maxClues: 2, maxLen: 32, batch: 20 });
  assert.equal(estimate.requests, 6236);
  assert.ok(estimate.promptTokens > 1_000_000);
  assert.ok(estimate.completionTokens > 1_000_000);
});

test("runPool respects the concurrency and surfaces the first failure", async () => {
  let inFlight = 0;
  let peak = 0;
  const seen = [];
  await runPool(
    Array.from({ length: 12 }, (_, i) => i),
    async (item) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      seen.push(item);
      inFlight--;
    },
    3
  );
  assert.equal(seen.length, 12);
  assert.ok(peak <= 3, `peak concurrency ${peak}`);

  await assert.rejects(
    () =>
      runPool([1, 2, 3], async (item) => {
        if (item === 2) throw new Error("boom");
      }, 2),
    /boom/
  );
});

test("parseArgs reads --flag value pairs and leaves bare flags true", () => {
  const { flags, rest } = parseArgs(["extra", "--locale", "fr-fr", "--dry-run", "--limit", "10"]);
  assert.equal(flags.get("locale"), "fr-fr");
  assert.equal(flags.get("dry-run"), true);
  assert.equal(flags.get("limit"), "10");
  assert.deepEqual(rest, ["extra"]);
});
