import { CellProba, Direction, Grid, GridValidity, Vec } from "grid";
import EventEmitter from "eventemitter3";
import * as fflate from "fflate";
import throttle from "lodash.throttle";
import type { Placement, SplitRootVerdict, UnblockSolution } from "auto-fill";
import { api } from "../api";
import { assetUrl } from "./utils/asset-url";
import { copyCellProbas } from "./utils/heatmap";
import { DeepPool, type DeepDictionary } from "./deep-pool";
import { buildDisplayForms, buildSpacedForms, mergeWords, normalizeWord } from "./utils/normalize";
import { setDisplayForms } from "../js/wordDisplay";
import type { DeepRequestOptions } from "./deep-protocol";
import type {
  ThemeResult,
  FinishResult,
  PlaceResult,
  StepResult,
  DeepenProgress,
  DeepenSolution,
  DeepenResult,
} from "./utils/theme";
import type { HandAnalysis } from "./utils/hand";
import type {
  VocabularyWord,
  ConstructThemeRequest,
  ConstructThemeResult,
} from "./utils/theme-construct";
import type { AgreementIssue } from "./utils/definition-search";
import { offensiveWords } from "./utils/offensive-words";
import { isVectorAsset } from "./utils/vector-asset";
import { decodeFreq } from "./utils/frequency";

export type Events = {
  "run-result": CellProba[][];
  "analyze-result": HandAnalysis | null;
  "search-result": string[];
  "autofill-result": Grid;
  "bail-result": undefined;
  "locale-changed": undefined;
  "start-locale-change": undefined;
  "searchword-result": string[];
  "searchdefinition-result": { title: string; text: string; note?: string }[];
  "checkagreement-result": AgreementIssue[];
  "setuserdefinition-done": undefined;
  "check-result": GridValidity;
  "theme-result": ThemeResult;
  "place-result": PlaceResult;
  "finish-result": FinishResult;
  "next-result": StepResult;
  "deepen-progress": DeepenProgress;
  "deepen-solution": DeepenSolution;
  "deepen-result": DeepenResult;
  "vocab-result": [VocabularyWord[]];
  "construct-result": ConstructThemeResult;
};

const SEARCH = 0;
const SUGGESTION = 1;
const DEFINITION = 2;
const THEME = 3;
const WORKER_NAMES = ["search", "suggestion", "definition", "theme"];
/** Vite only bundles a worker whose URL is spelled out in `new Worker(...)`. */
const createWorker: (() => Worker)[] = [
  () => new Worker(new URL("./workers/search", import.meta.url), { type: "module" }),
  () => new Worker(new URL("./workers/suggestion", import.meta.url), { type: "module" }),
  () => new Worker(new URL("./workers/definition", import.meta.url), { type: "module" }),
  () => new Worker(new URL("./workers/theme", import.meta.url), { type: "module" }),
];
/** Messages that acknowledge a load, not a request: they free no worker. */
const LOAD_ACKS = new Set(["loaded", "vectors-loaded", "distrib-result"]);
/** After a failed dictionary load, requests do not start another one for this long. */
const RETRY_DELAY_MS = 30_000;

/**
 * Front of the Web Workers.
 *
 * Everything is loaded on demand: a worker is created, and the dictionary
 * downloaded, when the first request needs them. Indexing the dictionary takes
 * hundreds of MB, which a phone browser answers by killing the page, so a page
 * that asks nothing (home, help…) must load nothing.
 */
export class WorkerController extends EventEmitter<Events> {
  private workers: (Worker | null)[] = [null, null, null, null];
  /** Per worker: settles once it holds its data. `null` until a request needs it. */
  private loads: (Promise<void> | null)[] = [null, null, null, null];
  private busy: boolean[] = [false, false, false, false];
  private queues: { type: string; data: string; themed: boolean }[][] = [[], [], [], []];
  private flagsBuffer: ArrayBuffer | SharedArrayBuffer;
  private flagsArray: Uint8Array;
  private locale: string;
  /** Bumped on a locale change, so that a load started before it is ignored. */
  private generation = 0;
  private loadId = 0;
  private dictionaryLoad: Promise<void> | null = null;
  private retryAt = 0;
  /** A locale change is reloading what was in use. */
  private reloading = false;
  private vectorsLoad: Promise<void> | null = null;
  private distributionLoad: Promise<[number, number][]> | null = null;
  /** The user's own clues (JSON), handed to the definition worker when it loads. */
  private userDefinitions: string | null = null;
  /**
   * Deep-search worker pool (`solver-completeness.md` phases 5-6): created on
   * the first deep request, never at app start, and never used by the click
   * path. `null` until then.
   */
  private deepPool: DeepPool | null = null;
  /** Last dictionary handed to the workers, replayed to a lazily created pool. */
  private dictionary: DeepDictionary | null = null;
  /**
   * Composed answers (`À CONTRE-LUMIÈRE`) by folded key → their spaced form.
   * Only the main thread needs it: the workers that place words (suggestion's
   * auto-fill) have their own `Dico`, which builds the same map.
   */
  private spacedForms = new Map<string, string>();
  /**
   * The faithful spelling to show for a word (`ETE` → `ÉTÉ`), registered with
   * `js/wordDisplay` so suggestion lists can render it. The workers keep
   * returning folds; only the rendered text changes.
   */
  private displayForms = new Map<string, string>();

  /* setting data */
  /* sending the buffer (copy) to worker */
  constructor(locale = "fr-fr") {
    super();
    if (!window.isSecureContext) {
      throw new Error("Not in a secure context");
    }
    if (crossOriginIsolated) {
      this.flagsBuffer = new SharedArrayBuffer(1);
    } else {
      console.error("NOT SECRURE");
      // SharedArrayBuffer requires cross-origin isolation; fall back to a
      // regular ArrayBuffer so the flag can still be written to.
      this.flagsBuffer = new ArrayBuffer(1);
    }
    this.flagsArray = new Uint8Array(this.flagsBuffer);
    this.flagsArray[0] = 0;
    this.locale = locale;
  }

  search(grid: Grid, coords: Vec, dir: Direction) {
    this._postMessage(
      "search",
      JSON.stringify({
        grid: grid.serialize(),
        coords,
        dir,
      }),
      SUGGESTION
    );
  }

  /** How many dictionary words there are per length. */
  getDistribution(): Promise<[number, number][]> {
    if (this.distributionLoad) return this.distributionLoad;
    const load: Promise<[number, number][]> = this.workerReady(SEARCH)
      .then(() => this.promisifiedCall<[number, number][]>({ type: "distribution" }, SEARCH, "distrib-result"))
      .catch((err) => {
        console.error("[worker] distribution failed:", err);
        return [] as [number, number][];
      })
      .then((distribution) => {
        // Empty: the dictionary did not load, ask again next time.
        if (!distribution.length && this.distributionLoad === load) this.distributionLoad = null;
        return distribution;
      });
    this.distributionLoad = load;
    return load;
  }

  checkGrid(grid: Grid) {
    this._postMessage(
      "check",
      JSON.stringify(grid.serialize()),
      SEARCH
    );
  }

  run = throttle((grid: Grid) => {
    this._postMessage(
      "run",
      JSON.stringify(grid.serialize()),
      SUGGESTION
    );
  }, 200);

  autofill(grid: Grid, words: string[]) {
    //   const data = autoFill(grid, words);
    //   this.emit('autofill-result', Grid.unserialize(data));
    this._postMessage(
      "autofill",
      JSON.stringify({
        grid: grid.serialize(),
        words,
      }),
      SUGGESTION
    );
  }

  searchWord(query: string) {
    this._postMessage("searchword", query, SEARCH);
  }

  searchDefinition(query: string[]) {
    this._postMessage(
      "searchdefinition",
      JSON.stringify(query),
      DEFINITION
    );
  }
  /**
   * Advisory *définition accordée* check of the clues typed on the grid: the
   * answer (`word`, bare letters) and the clue written for it. The definition
   * worker answers `checkagreement-result` with the pairs whose head word does
   * not agree, so the check step can list them without blocking anything.
   */
  checkAgreement(pairs: { word: string; clue: string }[]) {
    this._postMessage(
      "checkagreement",
      JSON.stringify(pairs),
      DEFINITION
    );
  }
  /** Kept until the definition worker loads: opening a grid must not load it. */
  setUserDefinitions(userDefinitions: Map<string, Set<string>>) {
    this.userDefinitions = JSON.stringify(
      Array.from(userDefinitions.entries()).map(([key, value]) => [
        key,
        Array.from(value.keys()),
      ])
    );
    if (this.loads[DEFINITION]) {
      this._postMessage("setuserdefinitions", this.userDefinitions, DEFINITION);
    }
  }

  private lastFocus: { focus: Vec | null; dir: Direction | null } = { focus: null, dir: null };
  /**
   * AC-3 analysis for the "by hand" fill mode. Without `focus`/`dir`, reuses
   * the last ones (e.g. a remote collaborator changed the grid).
   */
  analyze(grid: Grid, focus?: Vec | null, dir?: Direction | null) {
    if (focus !== undefined) this.lastFocus = { focus: focus && { x: focus.x, y: focus.y }, dir: dir ?? null };
    this._postMessage(
      "analyze",
      JSON.stringify({ grid: grid.serialize(), ...this.lastFocus }),
      THEME
    );
  }

  resolveTheme(theme: string, grid: Grid, topN = 50) {
    this._postMessage(
      "resolve",
      JSON.stringify({ theme, grid: grid.serialize(), topN }),
      THEME,
      !!theme
    );
  }

  verifyPlace(
    theme: string,
    grid: Grid,
    word: string,
    start: Vec,
    direction: Direction,
    topN = 50
  ) {
    this._postMessage(
      "place",
      JSON.stringify({ theme, grid: grid.serialize(), word, start, direction, topN }),
      THEME,
      !!theme
    );
  }

  finishGrid(theme: string, grid: Grid, topN = 50) {
    this._postMessage(
      "finish",
      JSON.stringify({ theme, grid: grid.serialize(), topN }),
      THEME,
      !!theme
    );
  }

  nextPlacement(theme: string, grid: Grid, topN = 50, skipped: number[] = []) {
    this._postMessage(
      "next",
      JSON.stringify({ theme, grid: grid.serialize(), topN, skipped }),
      THEME,
      !!theme
    );
  }

  /** `avoid`: fills the user has already seen, to get another one. */
  deepenGrid(theme: string, grid: Grid, topN = 50, budget = 5000, avoid: Placement[][] = []) {
    this._postMessage(
      "deepen",
      JSON.stringify({ theme, grid: grid.serialize(), topN, budget, avoid }),
      THEME,
      !!theme
    );
  }

  /**
   * The theme's vocabulary for a `rows × cols` grid (near-duplicates removed):
   * the top `n`, or with `perBand` up to that many words per length band.
   * `picks` broaden the search around the `seeds` they are close to.
   */
  themeVocabulary(seeds: string[], picks: string[], rows: number, cols: number, n = 40, perBand = 0) {
    this._postMessage("vocab", JSON.stringify({ seeds, picks, rows, cols, n, perBand }), THEME, true);
  }

  /** Build a grid around the picked theme words (pack → shape → proven fillable). */
  constructTheme(request: ConstructThemeRequest) {
    this._postMessage("construct", JSON.stringify(request), THEME, true);
  }

  /**
   * Prove whether the grid can be filled at all — the deep, complete-search
   * answer, split across the worker pool (`solver-completeness.md` phases 5-6).
   *
   * Resolves with the library's verdict, forwarded untouched: `proven: true`
   * means no fill exists — either every root-domain word was searched to a
   * conclusive, un-truncated verdict, or the plan diagnosed the grid before
   * splitting. `status: "solved"` carries the fill it found. `reason: "budget"`
   * with `proven: false` is **inconclusive** and must never be rendered as
   * "unsolvable".
   *
   * `options.maxNodes` is a **per-job** budget and defaults to
   * `DEFAULT_PROOF_MAX_NODES` (20 000): a deep search runs at 5-160 nodes/s and
   * cannot be interrupted from here, so the budget is what turns "hang" into
   * an honest `budget`. Raise it per call, and use {@link cancelDeep} to stop
   * one.
   *
   * Deliberately not wired into the click path: `canPlace` keeps its bounded
   * ladder and its tri-state answer. Nothing calls this yet — the UI for it is
   * `unblocking.md` phase 7.
   */
  proveUnfillable(
    grid: Grid,
    options: DeepRequestOptions = {}
  ): Promise<SplitRootVerdict> {
    return this.dictionaryReady().then(() =>
      this.getDeepPool().proveUnfillable(grid, options)
    );
  }

  /**
   * Verified grid edits that make the grid fillable, ranked — one deep search
   * per candidate edit, fanned out across the worker pool.
   *
   * `[]` means "no verified unblock found", never "this grid cannot be
   * unblocked" (only {@link proveUnfillable} may claim that). `maxEdits > 1`
   * runs the sequential compound pipeline on a single worker because each level
   * depends on the previous level's verification feedback.
   *
   * `options.maxNodesPerEdit` bounds **one** candidate search and defaults to
   * `DEFAULT_VERIFY_MAX_NODES_PER_EDIT` (2 000 — measured 1-9 nodes on real
   * solvable grids), so a single pathological candidate cannot serialize the
   * whole fan-out.
   */
  exploreUnblocks(
    grid: Grid,
    options: DeepRequestOptions = {}
  ): Promise<UnblockSolution[]> {
    return this.dictionaryReady().then(() =>
      this.getDeepPool().exploreUnblocks(grid, options)
    );
  }

  /**
   * Rearranged layouts that make the grid fillable, best first: for a grid no
   * single edit can fix ({@link exploreUnblocks} found nothing). Takes ~12 s.
   */
  repairLayout(grid: Grid): Promise<UnblockSolution[]> {
    return this.dictionaryReady().then(() => this.getDeepPool().repairLayout(grid));
  }

  private getDeepPool(): DeepPool {
    if (!this.deepPool) {
      this.deepPool = new DeepPool(() => this.dictionary);
    }
    return this.deepPool;
  }

  /**
   * Cancel any in-flight deep request.
   *
   * A deep search inside a worker cannot be interrupted (no `shouldStop` across
   * `postMessage`), so this terminates the pool's workers, rejects whatever was
   * running with a "cancelled" error, and leaves the pool ready to be rebuilt on
   * the next request with the current dictionary. Callers must treat that
   * rejection as "no answer", never as a verdict.
   */
  cancelDeep() {
    this.deepPool?.cancel();
  }

  /**
   * Terminate the deep pool and free its dictionaries. The next deep request
   * creates a fresh pool; nothing else depends on it.
   */
  destroyPool() {
    this.deepPool?.destroy();
    this.deepPool = null;
  }

  /** @param themed - the request ranks words by theme: it needs the vectors. */
  _postMessage(type: string, data: string, workerId: number, themed = false) {
    if (this.busy[workerId]) {
      this.queues[workerId].push({ type, data, themed });
      this.flagsArray[0] = 1;
      return;
    }
    this.busy[workerId] = true;
    this.flagsArray[0] = 0;
    void Promise.all([this.workerReady(workerId), themed ? this.vectorsReady() : null]).then(() => {
      try {
        this.getWorker(workerId).postMessage({ type, data });
      } catch (err) {
        this.busy[workerId] = false;
        console.error(`[worker] ${WORKER_NAMES[workerId]} postMessage("${type}") failed:`, err);
      }
    });
  }

  onMessage(workerId: number, event: MessageEvent) {
    const { type, data } = event.data;
    if (LOAD_ACKS.has(type)) return;
    this.busy[workerId] = false;
    if (type === "search-result") {
      this.emit("search-result", data);
    }
    if (type === "check-result") {
      this.emit("check-result", data);
    }
    if (type === "run-result") {
      copyCellProbas(data);
      this.emit("run-result", data);
    }
    if (type === "autofill-result") {
      this.emit("autofill-result", Grid.unserialize(data));
    }
    if (type === "bail-result") {
      this.emit("bail-result");
    }
    if (type == "searchword-result") {
      this.emit("searchword-result", data);
    }
    if (type == "searchdefinition-result") {
      this.emit("searchdefinition-result", data);
    }
    if (type === "checkagreement-result") {
      this.emit("checkagreement-result", data);
    }
    if (type == "setuserdefinitions-result") {
      this.emit("setuserdefinition-done");
    }
    if (type === "analyze-result") {
      this.emit("analyze-result", data);
    }
    if (type === "theme-result") {
      this.emit("theme-result", data);
    }
    if (type === "place-result") {
      this.emit("place-result", data);
    }
    if (type === "finish-result") {
      this.emit("finish-result", data);
    }
    if (type === "next-result") {
      this.emit("next-result", data);
    }
    if (type === "deepen-progress") {
      this.emit("deepen-progress", data);
    }
    if (type === "deepen-solution") {
      this.emit("deepen-solution", data);
    }
    if (type === "deepen-result") {
      this.emit("deepen-result", data);
    }
    if (type === "vocab-result") {
      this.emit("vocab-result", data);
    }
    if (type === "construct-result") {
      this.emit("construct-result", data);
    }
    const queue = this.queues[workerId];
    let job = queue.shift();
    if (!job) return;
    // Only the newest job of a type matters. Clue lookups are the exception:
    // the panel counts on one answer per question.
    if (job.type !== "searchdefinition") {
      const { type: next } = job;
      job = queue.filter((q) => q.type === next).pop() ?? job;
      this.queues[workerId] = queue.filter((q) => q.type !== next);
    }
    this._postMessage(job.type, job.data, workerId, job.themed);
  }

  destroy() {
    this.workers.forEach((worker) => worker?.terminate());
    this.workers = this.workers.map(() => null);
    this.loads = this.loads.map(() => null);
    this.destroyPool();
    this.removeAllListeners();
  }

  private getWorker(id: number): Worker {
    const existing = this.workers[id];
    if (existing) return existing;
    const worker = createWorker[id]();
    worker.addEventListener("message", (evt) => this.onMessage(id, evt));
    // Workers fail silently otherwise.
    worker.addEventListener("error", (evt) =>
      console.error(`[worker] ${WORKER_NAMES[id]} failed`, evt.message || evt)
    );
    this.workers[id] = worker;
    return worker;
  }

  /**
   * Settles once the dictionary is on the main thread, downloading it on the
   * first call. It never rejects: without a dictionary the workers answer that
   * they found nothing, which is what ends the spinners.
   */
  dictionaryReady(): Promise<void> {
    if (this.dictionaryLoad) return this.dictionaryLoad;
    // `locale-changed` makes the editor ask again: without a pause, a failing
    // download would restart itself forever.
    if (Date.now() < this.retryAt) return Promise.resolve();
    const generation = this.generation;
    const load = this._loadDictionary();
    this.dictionaryLoad = load;
    this.emit("start-locale-change");
    void load.then(() => {
      if (generation === this.generation) this.emit("locale-changed");
    });
    return load;
  }

  /** Is a dictionary on its way? */
  get loading(): boolean {
    return this.reloading || (!!this.dictionaryLoad && !this.dictionary);
  }

  private async _loadDictionary(): Promise<void> {
    const { generation, locale } = this;
    try {
      const [{ words, frequencies }, userWords, bannedWords] = await Promise.all([
        this._fetchLocale(locale),
        api.db.getWords() as Promise<string[]>,
        api.db.getBannedWords() as Promise<string[]>,
      ]);
      // The user switched language while this one was downloading: its
      // dictionary must not replace the newer one. Wait for that load instead.
      if (generation !== this.generation) return this.dictionaryReady();
      for (const word of userWords) words.push(word);
      // The deep pool, when it exists, must index the same dictionary as the
      // other workers; a pool created later reads it on creation.
      this.dictionary = { words, bannedWords, autoBanned: offensiveWords(locale), frequencies };
      this.spacedForms = buildSpacedForms(words);
      this.displayForms = buildDisplayForms(words);
      setDisplayForms(this.displayForms);
      this.deepPool?.setDictionary(this.dictionary);
    } catch (err) {
      if (generation !== this.generation) return this.dictionaryReady();
      console.error("[worker] dictionary failed to load:", err);
      this.dictionaryLoad = null;
      this.retryAt = Date.now() + RETRY_DELAY_MS;
    }
  }

  /** Settles (never rejects) once the worker holds its data, loading it on the first call. */
  private workerReady(id: number): Promise<void> {
    return (this.loads[id] ??= this._loadWorker(id));
  }

  private async _loadWorker(id: number): Promise<void> {
    const { generation } = this;
    try {
      if (id !== DEFINITION) await this.dictionaryReady();
      if (generation === this.generation) {
        if (id !== DEFINITION && !this.dictionary) {
          this.loads[id] = null;
          return;
        }
        await this._feed(id);
      }
    } catch (err) {
      console.error(`[worker] ${WORKER_NAMES[id]} failed to load:`, err);
      if (generation === this.generation) {
        // It may never have started: the next request gets a fresh one.
        this.workers[id]?.terminate();
        this.workers[id] = null;
        this.loads[id] = null;
        if (id === THEME) this.vectorsLoad = null;
        return;
      }
    }
    if (generation !== this.generation) return this.workerReady(id);
  }

  /** Hand a worker the data it answers from, and wait for its ack. */
  private _feed(id: number): Promise<void> {
    if (id === DEFINITION) {
      // It downloads and unpacks its own ~55 MB of text, which would otherwise
      // be held by this thread too.
      return this.promisifiedCall(
        {
          locale: this.locale,
          url: assetUrl(`/${this.locale}.zip`),
          userDefinitions: this.userDefinitions,
        },
        id,
        "loaded"
      );
    }
    const { words, bannedWords, autoBanned, frequencies } = this.dictionary!;
    // Only the workers that rank or place words need the knowability grades.
    const data =
      id === SEARCH
        ? { words, bannedWords }
        : id === SUGGESTION
        ? { words, bannedWords, frequencies, flags: this.flagsBuffer }
        : { words, bannedWords, frequencies, autoBanned };
    return this.promisifiedCall(data, id, "loaded");
  }

  /**
   * Settles once the theme vectors (50 MB) were handed to the theme worker.
   * Never rejects: without them, theme requests run unranked.
   */
  private vectorsReady(): Promise<void> {
    return (this.vectorsLoad ??= this._loadThemeVectors());
  }

  private async _loadThemeVectors(): Promise<void> {
    const { generation, locale } = this;
    try {
      const response = await fetch(assetUrl(`/${locale}.vec.bin`));
      if (!response.ok) throw new Error(`no embedding asset for ${locale}`);
      const buffer = await response.arrayBuffer();
      // The user switched language again while this was downloading.
      if (generation !== this.generation) return this.vectorsReady();
      // An SPA fallback answers a missing file with index.html and a 200.
      if (!isVectorAsset(buffer)) throw new Error(`no embedding asset for ${locale}`);
      // No need to wait for the ack: the worker reads its messages in order.
      this.getWorker(THEME).postMessage({ buffer }, [buffer]);
    } catch (err) {
      if (generation !== this.generation) return this.vectorsReady();
      this.vectorsLoad = null;
      console.warn("[worker] theme vectors unavailable:", err instanceof Error ? err.message : err);
    }
  }

  private _fetchLocale(locale: string) {
    return fetch(assetUrl(`/${locale}.zip`))
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `Failed to fetch dictionary: ${response.status} ${response.statusText}`
          );
        }
        return response.arrayBuffer();
      })
      .then(
        (data) =>
          new Promise<{
            words: string[];
            frequencies: Uint8Array | null;
          }>((resolve, reject) => {
            // The clues and the morphology map (55 MB) are the definition
            // worker's: do not unpack them here.
            const filter = ({ name }: { name: string }) => name === "dico.txt" || name === "freq.bin";
            fflate.unzip(new Uint8Array(data), { filter }, (err, decompressed) => {
              if (err) {
                return reject(err);
              }
              return resolve({
                words: new TextDecoder()
                  .decode(decompressed["dico.txt"])
                  .trim()
                  .split(","),
                // Knowability grades, one per word above, in the same order. A
                // locale zipped before `scripts/build-frequency.mjs` ran has
                // none: the app then ranks every word equally.
                frequencies: decodeFreq(decompressed["freq.bin"]),
              });
            });
          })
      );
  }

  private promisifiedCall<T>(data: any, workerId: number, event: string) {
    const worker = this.getWorker(workerId);
    const name = WORKER_NAMES[workerId];
    // Echoed by the ack, so that two loads of one worker are not mixed up.
    const loadId = ++this.loadId;
    return new Promise<T>((resolve, reject) => {
      const listenner = (evt: MessageEvent) => {
        if (evt.data.type === event && evt.data.loadId === loadId) {
          worker.removeEventListener("message", listenner);
          worker.removeEventListener("error", onError);
          if (evt.data.error) return reject(new Error(evt.data.error));
          resolve(evt.data.data);
        }
      };
      const onError = (evt: ErrorEvent) => {
        worker.removeEventListener("message", listenner);
        worker.removeEventListener("error", onError);
        reject(
          new Error(
            `[worker] ${name} errored before "${event}": ${evt.message || evt}`
          )
        );
      };
      worker.addEventListener("message", listenner);
      worker.addEventListener("error", onError);
      try {
        worker.postMessage({ ...data, loadId });
      } catch (err) {
        // Firefox throws "The provided callback is no longer runnable" here
        // when the worker script never loaded (e.g. missing COEP header on
        // /assets/ while the page is cross-origin isolated).
        worker.removeEventListener("message", listenner);
        worker.removeEventListener("error", onError);
        reject(
          new Error(`[worker] ${name} postMessage failed (script not loaded?): ${err}`)
        );
      }
    });
  }

  /**
   * Switch language. Only what is already loaded is reloaded: before the first
   * request, this just says which dictionary to get when one comes.
   */
  async setLocale(locale: string): Promise<void> {
    if (this.locale === locale) return;
    this.locale = locale;
    const generation = ++this.generation;
    const hadDictionary = !!this.dictionaryLoad;
    const inUse = this.loads.flatMap((load, id) => (load ? [id] : []));
    this.dictionary = null;
    this.dictionaryLoad = null;
    this.retryAt = 0;
    this.distributionLoad = null;
    this.loads = this.loads.map(() => null);
    // Never rank this locale's words with the previous locale's vectors.
    this.vectorsLoad = null;
    this.workers[THEME]?.postMessage({ clearVectors: true });
    if (!hadDictionary && !inUse.length && !this.reloading) return;
    this.reloading = true;
    this.emit("start-locale-change");
    if (hadDictionary) this.dictionaryLoad = this._loadDictionary();
    await Promise.all([this.dictionaryLoad, ...inUse.map((id) => this.workerReady(id))]);
    // Switched again meanwhile: that call reports the end.
    if (generation !== this.generation) return;
    this.reloading = false;
    this.emit("locale-changed");
  }

  /**
   * Add user words to the live dictionary and replay it to every worker.
   *
   * The worker-side `DictionaryIndex` is immutable, so "adding a word" is a full
   * rebuild: the whole word list is posted again to the search, suggestion and
   * theme workers that are in use (each answers `{ type: "loaded" }` once its index is rebuilt,
   * **measured 1.8-4.4 s (median 3.4 s) per worker** to normalise + index the
   * 460 464 fr-fr words, plus ~0.25 s to clone the list for each `postMessage`;
   * the rebuilds run in parallel, so the wall clock is roughly one of them) and to
   * the deep pool through {@link DeepPool.setDictionary}, which reloads existing
   * workers and replays lazily created ones. That cost is why this is a
   * user-initiated action and not something the editor does while typing.
   *
   * Runs *after* {@link dictionaryReady}, so it can never interleave
   * with `setLocale` and leave a worker holding a dictionary that never existed;
   * it re-reads {@link dictionary} once it starts for the same reason. The theme
   * worker clears its `analyzeHand` cache in its `loaded` handler, which is
   * required: that cache is keyed on the grid only.
   *
   * Emits `start-locale-change` before a rebuild and points the workers' `loads` at
   * it, so every worker request queues behind the new index.
   *
   * Emits `locale-changed` when everything acked and when nothing was new, which
   * is the signal `Editor.vue` uses to re-run the analysis, the validity check
   * and the simplified search — so a blocked slot it was showing gets rejudged
   * against the extended dictionary.
   *
   * @param words - words in any form; they are normalised and deduped.
   * @returns the normalised words that were actually new — an empty array means
   *   "already known" (the caller can say so and the analysis still re-runs).
   */
  addWords(words: string[]): Promise<string[]> {
    const result = this.dictionaryReady().then(() => {
      const dictionary = this.dictionary;
      if (!dictionary) {
        throw new Error("[worker] dictionary not loaded");
      }
      const added = mergeWords(dictionary.words, words);
      if (added.length === 0) {
        // Nothing to rebuild, but the caller asked for a fresh verdict.
        this.emit("locale-changed");
        return added;
      }
      dictionary.words.push(...added);
      // From the raw words, not the folded `added`: `mergeWords` strips the
      // composed-answer spaces, and those are what the wall is drawn from.
      for (const [key, form] of buildSpacedForms(words)) {
        if (!this.spacedForms.has(key)) this.spacedForms.set(key, form);
      }
      for (const [key, form] of buildDisplayForms(words)) {
        if (this.displayForms.has(key)) continue;
        this.displayForms.set(key, form);
      }
      setDisplayForms(this.displayForms);
      // Same signal as a locale switch: the editor marks its analysis as
      // refreshing and buttons that need the workers disable themselves until
      // `locale-changed`.
      this.emit("start-locale-change");
      const rebuild = this._replayDictionary(dictionary);
      // Requests wait for the workers through `loads`; this makes the rest
      // (deep pool, the next `addWords`) wait too. It never rejects, so one
      // failed reload does not break every later request.
      this.dictionaryLoad = rebuild.catch(() => undefined);
      return rebuild
        .then(() => added)
        .finally(() => {
          // Fired on failure too, so nothing waits forever on a reload that
          // will never finish.
          this.emit("locale-changed");
        });
    });
    return result.catch((err) => {
      // Never leave the caller hanging and never fake a success: the word is
      // not in the dictionary, and the UI says so.
      console.error("[worker] addWords failed:", err);
      throw err instanceof Error ? err : new Error(String(err));
    });
  }

  /**
   * The form to write into the grid for a dictionary word: the folded word with
   * the spaces of a composed answer kept (`ALABONNEFRANQUETTE` →
   * `A LA BONNE FRANQUETTE`), so `Grid.setWord` draws a word wall between the
   * parts.
   *
   * Placement paths (`Editor.onClick`, `Theme.commitWord`, the auto-fill
   * worker) call this before writing; anything else (search results, analysis,
   * the `WordList`) keeps using the folded word, which is what the grid stores.
   *
   * @param word a folded dictionary word
   * @returns the spaced form, or `word` unchanged when it is not composed
   */
  spaced(word: string): string {
    return this.spacedForms.get(word) ?? word;
  }

  /**
   * Re-feed the current dictionary to the workers that already index it, and
   * wait for their acks. The others will read it when they load.
   */
  private _replayDictionary(dictionary: DeepDictionary): Promise<void> {
    const feeds = [SEARCH, SUGGESTION, THEME].flatMap((id) => {
      const previous = this.loads[id];
      if (!previous) return [];
      const feed = previous.then(() => this._feed(id));
      const load: Promise<void> = feed.catch(() => {
        if (this.loads[id] === load) this.loads[id] = null;
      });
      this.loads[id] = load;
      return [feed];
    });
    return Promise.all(feeds).then(() => {
      // Reloads an existing pool, or feeds the dictionary a lazily created one
      // will read. AC-3 domains in the panel come from these workers, so the
      // reload is what makes a proposal see the new word.
      this.deepPool?.setDictionary(dictionary);
    });
  }
}

export const workerController = new WorkerController(
  localStorage.getItem("locale") || "fr-fr"
);
