/**
 * Learn the *house style* of a locale's clue list from the data itself, instead
 * of describing it by hand in a prompt.
 *
 * The premise: `definitions.txt` is 851 990 clues written by the real
 * lexicographers of this dictionary, and their register is measurable —
 * 55 % of clues are ≤ 20 characters, 15 % are a single synonym word (`HAI`,
 * `SAPIN`), and there is not one exclamation mark in the file. A prompt that
 * guesses otherwise produces text that is correct and foreign at the same time
 * (« MOMENT ENTRE MIDI ET LE SOIR » where the data says « PARTIE DU JOUR »).
 *
 * So this module:
 *
 *   1. **samples** real words that carry several clues, so the reader sees
 *      *variation over one meaning* (the thing a single clue cannot show);
 *   2. **measures** the register on the whole file (lengths, shapes, opening
 *      patterns, punctuation, synonym share) — numbers, never impressions;
 *   3. **renders** a compact profile file (a few hundred tokens) that is
 *      injected verbatim into the generation prompt;
 *   4. and optionally gets a model's own reading of the same sample
 *      (`scripts/learn-clue-style.mjs --refine`), appended under the numbers.
 *
 * Everything except the optional refinement is deterministic, so the profile is
 * auditable: same file in, same profile out.
 */
import { parseClues, fold } from "../build-definitions.mjs";

/**
 * Keys that are not words: the `_` fragments the source could not spell
 * (`INSTAR À L' _ DE`), model/vehicle designations (`V1`, `J3`), single letters.
 */
export function isJunkKey(key) {
  if (!key || key.length < 2) return true;
  if (/[_"]/.test(key)) return true;
  if (/^[A-Z]\d$/i.test(key)) return true; // V1, V2, J3
  return false;
}

/** Parse `definitions.txt` into `{key, clues}` rows, junk keys dropped. */
export function parseClueLines(text) {
  const rows = [];
  for (const line of String(text).split("\n")) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const key = line.slice(0, comma).trim().normalize("NFC");
    if (isJunkKey(key)) continue;
    const clues = parseClues(line.slice(comma + 1)).map((clue) => clue.trim()).filter(Boolean);
    if (clues.length) rows.push({ key, clues });
  }
  return rows;
}

/**
 * The rows a style can be read from: a word with real variation (4+ clues) but
 * not a pile (the source also folds several words into one line, which says
 * nothing about the register).
 */
export function selectMultiClueRows(rows, { min = 4, max = 12 } = {}) {
  return rows.filter((row) => row.clues.length >= min && row.clues.length <= max);
}

/** FNV-1a, so the sample is deterministic for a given seed. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Sample `count` words, deterministically: sort by `hash(seed:key)` and take the
 * head. `cluesPerWord` caps how many clues of a word the reader sees (piles are
 * noisy, and 8 is enough to show the register).
 */
export function sampleRows(rows, { count = 120, seed = "clue-style", cluesPerWord = 8 } = {}) {
  return [...rows]
    .sort((a, b) => hash(`${seed}:${a.key}`) - hash(`${seed}:${b.key}`))
    .slice(0, count)
    .map((row) => ({ key: row.key, clues: row.clues.slice(0, cluesPerWord) }));
}

/** The opening word of a clue (`QUI`, `RELATIF`, `SE`, `ACTION`…), without accents. */
export function openingWord(clue) {
  const match = /^[«"'(\s]*([A-Za-zÀ-ÖØ-öø-ÿŒœÆæ'-]+)/.exec(String(clue));
  if (!match) return "";
  return fold(match[1]);
}

/** `p`-th percentile of a sorted numeric array (nearest-rank). */
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/**
 * Measure a clue list. Everything the profile claims as a number comes from
 * here, so the profile can be checked against the file.
 *
 * @param {{key: string, clues: string[]}[]} rows
 */
export function styleStats(rows) {
  const clues = rows.flatMap((row) => row.clues);
  const lengths = clues.map((clue) => clue.length).sort((a, b) => a - b);
  const wordCounts = clues.map((clue) => clue.split(/\s+/).filter(Boolean).length);
  const clueCounts = rows.map((row) => row.clues.length).sort((a, b) => a - b);
  const share = (count) => (clues.length ? Math.round((1000 * count) / clues.length) / 10 : 0);
  const count = (predicate) => clues.filter(predicate).length;

  const openings = new Map();
  for (const clue of clues) {
    const word = openingWord(clue);
    if (!word) continue;
    openings.set(word, (openings.get(word) ?? 0) + 1);
  }
  const firstWords = [...openings]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word, n]) => ({ word, share: share(n) }));

  return {
    words: rows.length,
    clues: clues.length,
    clueCount: {
      median: percentile(clueCounts, 0.5),
      p90: percentile(clueCounts, 0.9),
      max: clueCounts.at(-1) ?? 0,
    },
    length: {
      p10: percentile(lengths, 0.1),
      median: percentile(lengths, 0.5),
      p90: percentile(lengths, 0.9),
      p99: percentile(lengths, 0.99),
      max: lengths.at(-1) ?? 0,
    },
    shares: {
      upTo20: share(count((clue) => clue.length <= 20)),
      upTo32: share(count((clue) => clue.length <= 32)),
      over40: share(count((clue) => clue.length > 40)),
      oneWord: share(count((clue) => clue.split(/\s+/).filter(Boolean).length === 1)),
      twoOrThreeWords: share(
        count((clue) => [2, 3].includes(clue.split(/\s+/).filter(Boolean).length))
      ),
      fourWordsOrMore: share(count((clue) => clue.split(/\s+/).filter(Boolean).length >= 4)),
      exclamation: share(count((clue) => clue.includes("!"))),
      question: share(count((clue) => clue.includes("?"))),
      comma: share(count((clue) => clue.includes(","))),
      ou: share(count((clue) => / OU /.test(clue))),
      et: share(count((clue) => / ET /.test(clue))),
      determinerStart: share(count((clue) => /^(UN|UNE|LE|LA|LES|L'|DU|DE LA|DES)\b/.test(clue))),
      relativeStart: share(count((clue) => /^(QUI|QUE|DONT)\b/.test(clue))),
      infinitiveStart: share(count((clue) => /^[A-ZÀ-Ö]{3,}(ER|IR|RE)\b/.test(clue))),
      actionStart: share(count((clue) => /^(ACTION|ART|FAIT|MANIÈRE|PERSONNE|CELLUI|CELUI|CEUX)\b/.test(clue))),
    },
    firstWords,
  };
}

/** The morphology readings of a sampled word, from the map's TSV. */
export function morphologyFor(key, morphoText, { limit = 3 } = {}) {
  const target = fold(key);
  const readings = [];
  for (const line of String(morphoText ?? "").split("\n")) {
    if (!line) continue;
    const cols = line.split("\t");
    if (cols.length < 8) continue;
    if (fold(cols[0]) !== target) continue;
    const [, lemma, categorie, genre, nombre, mode, temps, personne] = cols;
    const label = [categorie, genre, nombre, mode, temps, personne].filter(Boolean).join(" ");
    readings.push(lemma ? `${lemma} (${label})` : label);
    if (readings.length >= limit) break;
  }
  return readings;
}

/** The sample block of the prompt: `WORD [morphology]` then its clues. */
export function renderSampleBlock(sample, morphoText = "") {
  return sample
    .map((row) => {
      const readings = morphologyFor(row.key, morphoText);
      const head = readings.length ? `${row.key} — ${readings.join(" / ")}` : row.key;
      return `${head}\n${row.clues.map((clue) => `   « ${clue} »`).join("\n")}`;
    })
    .join("\n\n");
}

/** The language of a locale, for the words a profile is written in. */
export function languageOf(locale = "fr-fr") {
  if (locale.startsWith("es")) return "es";
  if (locale.startsWith("en")) return "en";
  return "fr";
}

/**
 * The prose of a profile, per language. The *numbers* are the same everywhere
 * (they come from the data); only the sentences around them change, because the
 * profile is injected verbatim into a prompt for that language.
 */
const PROFILE_TEXT = {
  fr: {
    measured: (stats, model, seed, generatedAt) =>
      `> Mesuré le ${generatedAt} sur ${stats.words} mots-réponses / ${stats.clues} définitions de\n` +
      `> \`definitions.txt\` (\`scripts/learn-clue-style.mjs\`, graine \`${seed}\`${model ? `, lecture \`${model}\`` : ""}).`,
    notEdited: "> **Ne pas éditer à la main** : relancer le script (la moitié chiffrée est recalculée).",
    measures: "## Mesures",
    register: "## Le registre",
    exemplars: "## Exemplaires réels (variation sur un même mot)",
    constraints: "## Contraintes à respecter",
    emptyReading: "(pas encore de lecture qualitative — relancer `node scripts/learn-clue-style.mjs --refine`)",
    lines: (stats, s) => [
      `- longueur : médiane **${stats.length.median}**, p90 **${stats.length.p90}**, p99 ${stats.length.p99} caractères ; ` +
        `**${s.upTo20} %** font ≤ 20 caractères, ${s.over40} % dépassent 40.`,
      `- forme : **${s.oneWord} %** tiennent en un seul mot (un synonyme sec : \`HAI\`, \`SAPIN\`), ` +
        `${s.twoOrThreeWords} % en 2-3 mots, ${s.fourWordsOrMore} % en 4 mots et plus.`,
      `- ponctuation : ${s.exclamation} % de « ! », ${s.question} % de « ? », ${s.comma} % de virgule, ` +
        `${s.ou} % de « OU », ${s.et} % de « ET » — la maison n'apostrophe pas le lecteur.`,
      `- ouvertures : déterminant ${s.determinerStart} %, QUI/QUE/DONT ${s.relativeStart} %, ` +
        `infinitif ${s.infinitiveStart} %, ACTION/ART/FAIT/MANIÈRE/PERSONNE ${s.actionStart} %.`,
    ],
    bullets: [
      `- Commence par chercher un **synonyme d'un seul mot** : si un synonyme exact existe ("HAI" pour ABHORRE, "SAPIN" pour ABIÉTIN), écris-le seul, sans article, sans « se dit de ». Une définition de 2 à 4 mots vient ensuite, une phrase en dernier recours.`,
      "- La définition se comprend seule, sans la grille : pas d'allusion à une autre case.",
      "- Jamais le mot-réponse ni un mot de sa famille dans la définition.",
      "- Accord avec la réponse : genre et nombre d'un nom ou d'un adjectif, mode et temps d'un verbe.",
      "- Majuscules, sans point final, sans guillemets, sans point d'exclamation.",
      "- Le jeu de mots, quand il vient, passe par le double sens ou l'expression détournée — jamais par une exclamation ni une devinette.",
    ],
  },
  es: {
    measured: (stats, model, seed, generatedAt) =>
      `> Medido el ${generatedAt} sobre ${stats.words} palabras-respuesta / ${stats.clues} definiciones de\n` +
      `> \`definitions.txt\` (\`scripts/learn-clue-style.mjs\`, semilla \`${seed}\`${model ? `, lectura de \`${model}\`` : ""}).`,
    notEdited: "> **No editar a mano**: volver a ejecutar el script (la mitad numérica se recalcula).",
    measures: "## Medidas",
    register: "## El registro",
    exemplars: "## Ejemplos reales (variación sobre una misma palabra)",
    constraints: "## Restricciones que debe respetar el generador",
    emptyReading: "(aún sin lectura cualitativa — ejecutar `node scripts/learn-clue-style.mjs --refine`)",
    lines: (stats, s) => [
      `- longitud: mediana **${stats.length.median}**, p90 **${stats.length.p90}**, p99 ${stats.length.p99} caracteres; ` +
        `**${s.upTo20} %** tienen 20 caracteres o menos, ${s.over40} % pasan de 40.`,
      `- forma: **${s.oneWord} %** caben en una sola palabra (un sinónimo seco: \`CURA\`, \`PÁRROCO\`), ` +
        `${s.twoOrThreeWords} % en 2-3 palabras, ${s.fourWordsOrMore} % en 4 o más.`,
      `- puntuación: ${s.exclamation} % de «!», ${s.question} % de «?», ${s.comma} % de coma, ` +
        `${s.ou} % de « O », ${s.et} % de « Y » — el diccionario no interpela al lector.`,
      `- aperturas: determinante ${s.determinerStart} %, QUI/QUE ${s.relativeStart} %, ` +
        `infinitivo ${s.infinitiveStart} %, NOMBRE/ACCIÓN/ARTE/PERSONA ${s.actionStart} %.`,
    ],
    bullets: [
      `- Empieza por buscar un **sinónimo de una sola palabra**: si existe uno exacto («CURA», «PÁRROCO» para ABAD), escríbelo solo, sin artículo y sin «se dice de». Una definición de 2 a 4 palabras viene después, una frase como último recurso.`,
      "- La definición se entiende sola, sin la cuadrícula: nada de alusiones a otra casilla.",
      "- Nunca la palabra-respuesta ni una palabra de su familia.",
      "- Concordancia con la respuesta: género y número de un nombre o adjetivo, modo y tiempo de un verbo.",
      "- Mayúsculas, sin punto final, sin comillas, sin signo de exclamación.",
      "- El juego de palabras, cuando aparece, va por el doble sentido o la expresión desviada — nunca por una exclamación ni una adivinanza.",
    ],
  },
  en: {
    measured: (stats, model, seed, generatedAt) =>
      `> Measured ${generatedAt} over ${stats.words} answer words / ${stats.clues} clues from\n` +
      `> \`definitions.txt\` (\`scripts/learn-clue-style.mjs\`, seed \`${seed}\`${model ? `, \`${model}\` reading` : ""}).`,
    notEdited: "> **Never edit by hand**: re-run the script (the numeric half is recomputed).",
    measures: "## Measurements",
    register: "## The register",
    exemplars: "## Real exemplars (variation on one word)",
    constraints: "## Constraints the generator must keep",
    emptyReading: "(no qualitative reading yet — run `node scripts/learn-clue-style.mjs --refine`)",
    lines: (stats, s) => [
      `- length: median **${stats.length.median}**, p90 **${stats.length.p90}**, p99 ${stats.length.p99} characters; ` +
        `**${s.upTo20} %** are 20 characters or fewer, ${s.over40} % exceed 40.`,
      `- shape: **${s.oneWord} %** are a single word (a bare synonym: \`STRAND\`, \`DESERT\`), ` +
        `${s.twoOrThreeWords} % are 2-3 words, ${s.fourWordsOrMore} % are 4 or more.`,
      `- punctuation: ${s.exclamation} % use «!», ${s.question} % use «?», ${s.comma} % a comma, ` +
        `${s.ou} % « OR », ${s.et} % « AND » — this dictionary never shouts at the solver.`,
      `- openings: determiner ${s.determinerStart} %, WHO/THAT ${s.relativeStart} %, ` +
        `infinitive ${s.infinitiveStart} %, ACT/ART/PERSON ${s.actionStart} %.`,
    ],
    bullets: [
      `- Start by looking for a **one-word synonym**: if an exact one exists ("STRAND" or "DESERT" for ABANDON, "STERNWARD" for ABAFT), write it alone, no article. A 2-4 word definition comes next; a full sentence is the last resort.`,
      "- A clue reads on its own, without the grid: no reference to another entry.",
      "- Never the answer, nor a word of its family, inside the clue.",
      "- Agree with the answer: gender and number for a noun or adjective, tense for a verb.",
      "- Uppercase, no final full stop, no quotation marks, no exclamation mark.",
      "- Wordplay, when it comes, works through a double meaning or a turned expression — never through an exclamation or a riddle.",
    ],
  },
};

/**
 * Render the profile file. Everything here is injected into **every** request of
 * `--style corpus`, so it is kept to a few hundred tokens (~2-4 KB): the compact
 * measurements, the qualitative reading, a handful of exemplars, and the
 * constraints. The full sampled words live in the `*.sample.json` sidecar — a
 * 28 KB profile would cost more in prompt tokens than the generation itself.
 *
 * The numbers come *before* the prose on purpose: the file stays auditable even
 * when the model's reading drifts.
 *
 * @param {object} options
 * @param {ReturnType<typeof styleStats>} options.stats
 * @param {{key: string, clues: string[]}[]} options.sample
 * @param {string} [options.reading] the refined, qualitative section
 * @param {number} [options.exemplars] how many sampled words to quote (default 8)
 */
export function renderProfile({
  stats,
  sample,
  reading = "",
  locale = "fr-fr",
  seed = "clue-style",
  model = "",
  exemplars = 8,
  generatedAt = new Date().toISOString().slice(0, 10),
}) {
  const s = stats.shares;
  const lang = languageOf(locale);
  const text = PROFILE_TEXT[lang] ?? PROFILE_TEXT.fr;
  const quoted = sample.slice(0, exemplars);
  const firstWords = stats.firstWords
    .slice(0, 12)
    .map((entry) => `\`${entry.word}\` ${entry.share} %`)
    .join(" · ");
  const lines = [
    `# ${lang === "fr" ? "Style des définitions" : lang === "es" ? "Estilo de las definiciones" : "Clue register"} — ${locale}`,
    "",
    text.measured(stats, model, seed, generatedAt),
    text.notEdited,
    "",
    text.measures,
    "",
    ...text.lines(stats, s),
    lang === "fr" ? `- premiers mots : ${firstWords}.` : lang === "es" ? `- primeras palabras: ${firstWords}.` : `- most common openings: ${firstWords}.`,
    "",
    text.register,
    "",
  ];
  if (reading) {
    lines.push(reading.trim(), "");
  } else {
    lines.push(text.emptyReading, "");
  }
  lines.push(
    text.exemplars,
    "",
    ...quoted.map((entry) => `- **${entry.key}** — ${entry.clues.slice(0, 6).map((clue) => `« ${clue} »`).join(" · ")}`),
    "",
    text.constraints,
    "",
    ...text.bullets,
    ""
  );
  return lines.join("\n");
}

/**
 * The generation prompt of a style learned on the data: hard rules first (they
 * are what the validators enforce), then the profile verbatim, then the JSON
 * contract. The profile is a markdown file, so it survives the trip intact.
 */
export function corpusSystemPrompt({ profile, locale = "fr-fr", maxLen = 45, maxClues = 2 }) {
  const language = locale.startsWith("es") ? "espagnol" : locale.startsWith("en") ? "anglais" : "français";
  return `Tu rédiges des définitions de mots fléchés pour un dictionnaire de jeu, en ${language}.

On te donne une liste de mots-réponses. Pour chacun, écris jusqu'à ${maxClues} définitions, dans le style de la maison décrit ci-dessous. Ce style a été mesuré sur les définitions réelles du dictionnaire : imite-le plutôt que d'écrire des définitions d'encyclopédie.

Règles, sans exception :
- ${maxLen} caractères au plus par définition, espaces comprises ; en majuscules ; sans point final ; sans guillemets ; sans point d'exclamation.
- La définition ne contient JAMAIS le mot-réponse ni un mot de sa famille.
- La définition s'accorde avec le mot-réponse : un nom féminin pluriel se définit par un groupe nominal féminin pluriel ; un verbe par une phrase verbale au même mode et temps, ou un infinitif ; un adjectif par un adjectif de même genre et nombre.
- Pas de traduction, pas de numéro de sens, pas d'explication.

---

${String(profile).trim()}

---

Réponds uniquement par un objet JSON de la forme :
{"definitions":[{"word":"MOT-REPONSE","clues":["DEFINITION 1","DEFINITION 2"]}]}
Chaque mot-réponse fourni doit apparaître une fois, recopié exactement (mêmes accents, mêmes majuscules).`;
}
