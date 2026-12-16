/**
 * Unit tests for the UD-treebank → morphology-map extractor (phase B2).
 *
 * The vocabulary is shared with the resolver, so these tests pin the *values*
 * the resolver branches on (`Verbe`, `participle`, `gerund`, `plural`…), not
 * just the shape of the map.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  UPOS_CATEGORIE,
  buildMorphoMap,
  conlluRows,
  dictionaryKeys,
  formatMapLine,
  morphoOf,
  morphoOfEagles,
  commonestFirst,
  fixPenn,
  morphoOfPenn,
  parseConllu,
  parseFeats,
} from "./build-morphology.mjs";
import { buildSpellings, fold } from "./build-definitions.mjs";

test("parseFeats reads the CoNLL-U FEATS column", () => {
  assert.deepEqual(parseFeats("Gender=Fem|Number=Plur|Case=Nom"), {
    Gender: "Fem",
    Number: "Plur",
    Case: "Nom",
  });
  assert.deepEqual(parseFeats("_"), {});
  assert.deepEqual(parseFeats(""), {});
});

test("UPOS maps to the resolver's categories, and only those", () => {
  assert.equal(UPOS_CATEGORIE.VERB, "Verbe");
  assert.equal(UPOS_CATEGORIE.AUX, "Verbe");
  assert.equal(UPOS_CATEGORIE.NOUN, "Nom commun");
  assert.equal(UPOS_CATEGORIE.ADJ, "Adjectif qualificatif");
  assert.equal(UPOS_CATEGORIE.PROPN, "Nom propre");
  // closed classes come from the locale's table, never from the map
  for (const upos of ["DET", "PRON", "ADP", "ADV", "CCONJ", "SCONJ", "NUM", "PUNCT", "X"]) {
    assert.equal(UPOS_CATEGORIE[upos], undefined);
    assert.equal(morphoOf(upos, ""), null);
  }
});

test("a Spanish noun carries gender and number", () => {
  assert.deepEqual(morphoOf("NOUN", "Gender=Fem|Number=Plur"), {
    categorie: "Nom commun",
    genre: "feminine",
    nombre: "plural",
    mode: "",
    temps: "",
    personne: "",
  });
});

test("a finite verb carries mood, tense, person and number", () => {
  // `abandonó`: pretérito perfecto simple, 3rd person singular
  assert.deepEqual(morphoOf("VERB", "Mood=Ind|Number=Sing|Person=3|Tense=Past|VerbForm=Fin"), {
    categorie: "Verbe",
    genre: "",
    nombre: "singular",
    mode: "indicative",
    temps: "past",
    personne: "thirdPerson",
  });
  // `abandonaba`: imperfect — `Tense=Imp`, which must not be read as `Mood=Imp`
  assert.equal(
    morphoOf("VERB", "Mood=Ind|Tense=Imp|VerbForm=Fin").temps,
    "imperfect"
  );
  // `abandone`: subjunctive
  assert.equal(
    morphoOf("VERB", "Mood=Sub|Tense=Pres|VerbForm=Fin").mode,
    "subjunctive"
  );
  assert.equal(
    morphoOf("VERB", "Mood=Cnd|VerbForm=Fin").mode,
    "conditional"
  );
});

test("non-finite verb forms: infinitive, participle (agreeing), gerund (not)", () => {
  assert.equal(morphoOf("VERB", "VerbForm=Inf").mode, "infinitive");
  // a participle agrees, so it keeps its gender/number
  assert.deepEqual(
    morphoOf("VERB", "Gender=Fem|Number=Plur|Tense=Past|VerbForm=Part"),
    {
      categorie: "Verbe",
      genre: "feminine",
      nombre: "plural",
      mode: "participle",
      temps: "past",
      personne: "",
    }
  );
  // a gerund never agrees: its own mode, so the resolver leaves it alone
  assert.deepEqual(morphoOf("VERB", "VerbForm=Ger"), {
    categorie: "Verbe",
    genre: "",
    nombre: "",
    mode: "gerund",
    temps: "",
    personne: "",
  });
});

test("an English verb gets the same vocabulary", () => {
  // `walked`
  assert.equal(morphoOf("VERB", "Tense=Past|VerbForm=Fin").temps, "past");
  // `walking` (-ing is `VerbForm=Part` in EWT, `Ger` in other treebanks)
  assert.equal(morphoOf("VERB", "Tense=Pres|VerbForm=Part").mode, "participle");
  assert.equal(morphoOf("VERB", "VerbForm=Ger").mode, "gerund");
});

const CONLLU = [
  "# sent_id = 1",
  "# text = Las casas son grandes",
  "1\tLas\tel\tDET\tDA0FP0\tGender=Fem|Number=Plur|PronType=Art\t2\tdet\t_\t_",
  "2\tcasas\tcasa\tNOUN\tNCFP000\tGender=Fem|Number=Plur\t_\t_\t_\t_",
  "3-4\tson\tser\tVERB\t_\t_\t_\t_\t_\t_",
  "3\tson\tser\tAUX\tVSIP3P0\tMood=Ind|Number=Plur|Person=3|Tense=Pres|VerbForm=Fin\t_\t_\t_\t_",
  "4\tgrandes\tgrande\tADJ\tAQ0CCP0\tDegree=Cmp|Number=Plur\t_\t_\t_\t_",
  "",
  "1\tcorriendo\tcorrer\tVERB\t_\tVerbForm=Ger\t_\t_\t_\t_",
  "",
].join("\n");

test("parseConllu skips comments, multi-word tokens and empty nodes", () => {
  const tokens = parseConllu(CONLLU);
  assert.deepEqual(
    tokens.map((t) => t.form),
    ["Las", "casas", "son", "grandes", "corriendo"]
  );
  assert.equal(tokens[1].lemma, "casa");
  assert.equal(tokens[1].upos, "NOUN");
});

test("buildMorphoMap keeps dictionary forms and their faithful spelling", () => {
  const words = ["CASA", "CASAS", "GRANDE", "GRANDES", "CORRER", "CORRIENDO", "SON"];
  const dictionary = dictionaryKeys(words);
  const spellings = buildSpellings(words);
  const rows = buildMorphoMap(conlluRows(parseConllu(CONLLU)), dictionary, spellings);

  // the determiner and the auxiliary-as-VERB are in; DET is not
  assert.deepEqual(
    rows.map((r) => formatMapLine(r)),
    [
      "CASAS\tCASA\tNom commun\tfeminine\tplural\t\t\t",
      "CORRIENDO\tCORRER\tVerbe\t\t\tgerund\t\t",
      "GRANDES\tGRANDE\tAdjectif qualificatif\t\tplural\t\t\t",
      "SON\tSER\tVerbe\t\tplural\tindicative\tpresent\tthirdPerson",
    ]
  );
});

test("a form outside the dictionary is dropped, and a lemma is folded for lookup", () => {
  const dictionary = dictionaryKeys(["CASAS"]); // no CORRIENDO, no SON
  const rows = buildMorphoMap(conlluRows(parseConllu(CONLLU)), dictionary, buildSpellings(["CASAS"]));
  assert.deepEqual(rows.map((r) => r.form), ["CASAS"]);
  // the lemma key is folded, the spelling is the dictionary's (or the treebank's)
  assert.equal(rows[0].lemmaKey, "CASA");
  assert.equal(rows[0].lemma, "CASA");
});

test("the faithful dictionary spelling wins over the treebank's", () => {
  // dico.txt spells it `ABANDONÓ`; the treebank's own column is also accented,
  // but only the dictionary is what the panel renders
  const rows = buildMorphoMap(
    conlluRows([{ form: "abandonó", lemma: "abandonar", upos: "VERB", feats: "VerbForm=Fin|Mood=Ind|Tense=Past|Person=3|Number=Sing" }]),
    dictionaryKeys(["ABANDONÓ", "ABANDONAR"]),
    buildSpellings(["ABANDONÓ", "ABANDONAR"])
  );
  assert.equal(rows[0].form, "ABANDONÓ");
  assert.equal(rows[0].lemma, "ABANDONAR");
  assert.equal(fold(rows[0].form), "ABANDONO");
});

test("duplicate attestations collapse to one line", () => {
  const rows = buildMorphoMap(
    conlluRows([
      { form: "casas", lemma: "casa", upos: "NOUN", feats: "Gender=Fem|Number=Plur" },
      { form: "casas", lemma: "casa", upos: "NOUN", feats: "Gender=Fem|Number=Plur" },
    ]),
    dictionaryKeys(["CASAS"]),
    buildSpellings(["CASAS"])
  );
  assert.equal(rows.length, 1);
});

test("a one-letter form is skipped unless asked for", () => {
  const conj = [{ form: "y", lemma: "y", upos: "CCONJ", feats: "" }];
  const adp = [{ form: "a", lemma: "a", upos: "ADP", feats: "" }];
  assert.deepEqual(buildMorphoMap(conlluRows(conj), dictionaryKeys(["Y"]), new Map()), []);
  assert.deepEqual(buildMorphoMap(conlluRows(adp), dictionaryKeys(["A"]), new Map()), []);
});

// ── FreeLing ────────────────────────────────────────────────────────────────

test("an EAGLES noun tag carries gender and number", () => {
  assert.deepEqual(morphoOfEagles("NCFS000"), {
    categorie: "Nom commun", genre: "feminine", nombre: "singular",
    mode: "", temps: "", personne: "",
  });
  assert.equal(morphoOfEagles("NCMP000").nombre, "plural");
  assert.equal(morphoOfEagles("NCMN000").genre, "masculine");
  assert.equal(morphoOfEagles("NP00000").categorie, "Nom propre");
  // determiners, pronouns, dates and units are closed classes
  for (const tag of ["DA0FS0", "PP3FS000", "Z", "W"]) assert.equal(morphoOfEagles(tag), null);
});

test("an EAGLES verb tag decodes mood, tense, person and number", () => {
  // `habla`: indicative present 3rd singular
  assert.deepEqual(morphoOfEagles("VMIP3S0"), {
    categorie: "Verbe", genre: "", nombre: "singular",
    mode: "indicative", temps: "present", personne: "thirdPerson",
  });
  // `hablaba`: imperfect — `Tense=Imp` is not `Mood=Imp`
  assert.equal(morphoOfEagles("VMII1S0").temps, "imperfect");
  // `habló`: pretérito perfecto simple
  assert.equal(morphoOfEagles("VMIS3S0").temps, "past");
  // `hablará`: future
  assert.equal(morphoOfEagles("VMIF3S0").temps, "future");
  // `hablara`: imperfect subjunctive
  assert.deepEqual(
    [morphoOfEagles("VMSI3S0").mode, morphoOfEagles("VMSI3S0").temps],
    ["subjunctive", "imperfect"]
  );
  // `hablaría`: conditional is a mood for us, so a note can say "condicional"
  assert.equal(morphoOfEagles("VMIC3S0").mode, "conditional");
  // `habla` (imperative, 2nd person): mode letter M, tense 0
  assert.deepEqual(
    [morphoOfEagles("VMM02S0").mode, morphoOfEagles("VMM02S0").personne, morphoOfEagles("VMM02S0").nombre],
    ["imperative", "secondPerson", "singular"]
  );
});

test("EAGLES non-finite forms: infinitive, participle (agreeing), gerund (not)", () => {
  assert.equal(morphoOfEagles("VMN0000").mode, "infinitive");
  // `abandonado`: participle, so it keeps its gender/number
  const part = morphoOfEagles("VMP00SM");
  assert.deepEqual([part.mode, part.temps], ["participle", "past"]);
  assert.deepEqual([part.genre, part.nombre], ["masculine", "singular"]);
  const fem = morphoOfEagles("VMP00PF");
  assert.deepEqual([fem.genre, fem.nombre], ["feminine", "plural"]);
  // `abandonando`: gerund, never agreed
  const ger = morphoOfEagles("VMG0000");
  assert.deepEqual([ger.mode, ger.genre, ger.nombre], ["gerund", "", ""]);
});

test("a Penn tag decodes into the same vocabulary", () => {
  assert.deepEqual(morphoOfPenn("NNS"), {
    categorie: "Nom commun", genre: "", nombre: "plural",
    mode: "", temps: "", personne: "",
  });
  assert.equal(morphoOfPenn("VBD").temps, "past");
  assert.equal(morphoOfPenn("VBG").mode, "participle");
  assert.equal(morphoOfPenn("VBZ").personne, "thirdPerson");
  // a tag the resolver does not agree is skipped
  assert.equal(morphoOfPenn("RB"), null);
});

test("English gets the verbs FreeLing leaves out, not its wrong pasts", () => {
  const rows = fixPenn([
    { form: "wound", lemma: "wound", morpho: morphoOfPenn("VBD") },
    { form: "wounded", lemma: "wound", morpho: morphoOfPenn("VBD") },
    { form: "cut", lemma: "cut", morpho: morphoOfPenn("VBD") },
  ]);
  const past = (lemma) => rows.filter((r) => r.lemma === lemma && r.morpho.mode === "indicative" && r.morpho.temps === "past").map((r) => r.form);
  assert.deepEqual(past("wound"), ["wounded"]);
  assert.deepEqual(past("cut"), ["cut"]);
  assert.deepEqual(past("go"), ["went"]);
  assert.deepEqual(past("be"), ["was", "were"]);
});

test("the commonest spelling of a form leads", () => {
  const rows = [{ formKey: "LEARNED" }, { formKey: "LEARNT" }, { formKey: "WENT" }];
  const sorted = commonestFirst(rows, ["LEARNED", "LEARNT", "WENT"], [90, 40, 120]);
  assert.deepEqual(sorted.map((r) => r.formKey), ["WENT", "LEARNED", "LEARNT"]);
});

test("FreeLing lines build the same map rows as a treebank", () => {
  const entries = [
    { form: "casas", lemma: "casa", morpho: morphoOfEagles("NCFP000") },
    { form: "hablando", lemma: "hablar", morpho: morphoOfEagles("VMG0000") },
    { form: "abandonó", lemma: "abandonar", morpho: morphoOfEagles("VMIS3S0") },
    // not in the dictionary
    { form: "jirafa", lemma: "jirafa", morpho: morphoOfEagles("NCFS000") },
  ];
  const words = ["CASAS", "HABLANDO", "ABANDONÓ", "ABANDONAR", "CASA", "HABLAR"];
  const rows = buildMorphoMap(entries, dictionaryKeys(words), buildSpellings(words));
  assert.deepEqual(rows.map(formatMapLine), [
    "ABANDONÓ\tABANDONAR\tVerbe\t\tsingular\tindicative\tpast\tthirdPerson",
    "CASAS\tCASA\tNom commun\tfeminine\tplural\t\t\t",
    "HABLANDO\tHABLAR\tVerbe\t\t\tgerund\t\t",
  ]);
});

test("a noun plural and a verb form of one lemma stay two readings", () => {
  // `houses → house`: the noun plural must survive next to the verb form, or the
  // note the pane shows would depend on a tiebreak
  const words = ["HOUSES", "HOUSE"];
  const rows = buildMorphoMap(
    [
      { form: "houses", lemma: "house", morpho: morphoOfPenn("NNS") },
      { form: "houses", lemma: "house", morpho: morphoOfPenn("VBZ") },
    ],
    dictionaryKeys(words),
    buildSpellings(words)
  );
  assert.deepEqual(rows.map((r) => r.categorie), ["Nom commun", "Verbe"]);
  // …and the noun sorts first, which is the reading the resolver shows
  assert.equal(rows[0].nombre, "plural");
});

test("every person, mood and accent of a shared form is its own line", () => {
  const entry = (form, tag) => ({ form, lemma: "cantar", morpho: morphoOfEagles(tag) });
  // the grid answer CANTO is *canto* and *cantó*; CANTABA is two persons
  const words = ["CANTO", "CANTABA", "CANTAR"];
  const rows = buildMorphoMap(
    [entry("cantaba", "VMII1S0"), entry("cantaba", "VMII3S0"), entry("canto", "VMIP1S0"), entry("cantó", "VMIS3S0")],
    dictionaryKeys(words),
    buildSpellings(words)
  );
  assert.deepEqual(rows.map((r) => [r.form, r.temps, r.personne]), [
    ["CANTABA", "imperfect", "firstPerson"],
    ["CANTABA", "imperfect", "thirdPerson"],
    ["CANTO", "present", "firstPerson"],
    ["CANTÓ", "past", "thirdPerson"],
  ]);
});

test("a reading that says less than another is dropped", () => {
  const words = ["CASAS", "CASA"];
  const rows = buildMorphoMap(
    [
      { form: "casas", lemma: "casa", morpho: morphoOfEagles("NCCP000") },
      { form: "casas", lemma: "casa", morpho: morphoOfEagles("NCFP000") },
    ],
    dictionaryKeys(words),
    buildSpellings(words)
  );
  assert.deepEqual(rows.map((r) => r.genre), ["feminine"]);
});

test("a lemma-only link fills in, but never overrides, a structured line", () => {
  const words = ["CASAS", "CASA"];
  const dictionary = dictionaryKeys(words);
  const spellings = buildSpellings(words);
  const structured = buildMorphoMap(
    [{ form: "casas", lemma: "casa", morpho: morphoOfEagles("NCFP000") }],
    dictionary, spellings
  );
  const withLink = buildMorphoMap(
    [
      { form: "casas", lemma: "casa", morpho: { categorie: "", genre: "", nombre: "", mode: "", temps: "", personne: "" } },
      { form: "casas", lemma: "casa", morpho: morphoOfEagles("NCFP000") },
    ],
    dictionary, spellings
  );
  // still one line for the pair, and it is the one that carries the features
  assert.equal(withLink.length, 1);
  assert.equal(formatMapLine(withLink[0]), formatMapLine(structured[0]));
  assert.equal(withLink[0].nombre, "plural");
});
