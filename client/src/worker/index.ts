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

class WorkerController extends EventEmitter<Events> {
  public searchWorker: Worker;
  public suggestionWorker: Worker;
  public definitionWorker: Worker;
  public themeWorker: Worker;
  private busy: boolean[] = [false, false, false, false];
  private queues: { type: string; data: string }[][] = [[], [], [], []];
  private flagsBuffer: ArrayBuffer | SharedArrayBuffer;
  private flagsArray: Uint8Array;
  private distribution: [number, number][];
  private searchWorkerId = 0;
  private suggestionWorkerId = 1;
  private definitionWorkerId = 2;
  private themeWorkerId = 3;
  private locale = "";
  public loadingPromise;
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
    this.loadingPromise = new Promise((resolve) => setTimeout(resolve, 1000));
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
    this.distribution = [];
    this.searchWorker = new Worker(
      new URL("./workers/search", import.meta.url),
      { type: "module" }
    );
    this.suggestionWorker = new Worker(
      new URL("./workers/suggestion", import.meta.url),
      { type: "module" }
    );
    this.definitionWorker = new Worker(
      new URL("./workers/definition", import.meta.url),
      { type: "module" }
    );
    this.themeWorker = new Worker(
      new URL("./workers/theme", import.meta.url),
      { type: "module" }
    );
    this.searchWorker.addEventListener("message", (evt) =>
      this.onMessage(this.searchWorkerId, evt)
    );
    this.suggestionWorker.addEventListener("message", (evt) =>
      this.onMessage(this.suggestionWorkerId, evt)
    );
    this.definitionWorker.addEventListener("message", (evt) =>
      this.onMessage(this.definitionWorkerId, evt)
    );
    this.themeWorker.addEventListener("message", (evt) =>
      this.onMessage(this.themeWorkerId, evt)
    );
    // Workers fail silently otherwise: a load/runtime error just leaves
    // setLocale's Promise.all hanging with no "loaded" message.
    this.searchWorker.addEventListener("error", (evt) =>
      console.error("[worker] search failed", evt.message || evt)
    );
    this.suggestionWorker.addEventListener("error", (evt) =>
      console.error("[worker] suggestion failed", evt.message || evt)
    );
    this.definitionWorker.addEventListener("error", (evt) =>
      console.error("[worker] definition failed", evt.message || evt)
    );
    this.themeWorker.addEventListener("error", (evt) =>
      console.error("[worker] theme failed", evt.message || evt)
    );
    this.setLocale(locale);
  }

  search(grid: Grid, coords: Vec, dir: Direction) {
    this._postMessage(
      "search",
      JSON.stringify({
        grid: grid.serialize(),
        coords,
        dir,
      }),
      this.suggestionWorkerId
    );
  }

  getDistribution() {
    return this.loadingPromise.then(() => this.distribution);
  }

  checkGrid(grid: Grid) {
    this._postMessage(
      "check",
      JSON.stringify(grid.serialize()),
      this.searchWorkerId
    );
  }

  run = throttle((grid: Grid) => {
    this._postMessage(
      "run",
      JSON.stringify(grid.serialize()),
      this.suggestionWorkerId
    );
  }, 200);

  autofill(grid: Grid, words: string[]) {
    this.loadingPromise.then(() => {
      //   const data = autoFill(grid, words);
      //   this.emit('autofill-result', Grid.unserialize(data));
      this._postMessage(
        "autofill",
        JSON.stringify({
          grid: grid.serialize(),
          words,
        }),
        this.suggestionWorkerId
      );
    });
  }

  searchWord(query: string) {
    this.loadingPromise.then(() => {
      this._postMessage("searchword", query, this.searchWorkerId);
    });
  }

  searchDefinition(query: string[]) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "searchdefinition",
        JSON.stringify(query),
        this.definitionWorkerId
      );
    });
  }
  /**
   * Advisory *définition accordée* check of the clues typed on the grid: the
   * answer (`word`, bare letters) and the clue written for it. The definition
   * worker answers `checkagreement-result` with the pairs whose head word does
   * not agree, so the check step can list them without blocking anything.
   */
  checkAgreement(pairs: { word: string; clue: string }[]) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "checkagreement",
        JSON.stringify(pairs),
        this.definitionWorkerId
      );
    });
  }
  setUserDefinitions(userDefinitions: Map<string, Set<string>>) {
    this.loadingPromise.then(() => {
      const data = JSON.stringify(
        Array.from(userDefinitions.entries()).map(([key, value]) => [
          key,
          Array.from(value.keys()),
        ])
      );
      this._postMessage("setuserdefinitions", data, this.definitionWorkerId);
    });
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
      this.themeWorkerId
    );
  }

  resolveTheme(theme: string, grid: Grid, topN = 50) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "resolve",
        JSON.stringify({ theme, grid: grid.serialize(), topN }),
        this.themeWorkerId
      );
    });
  }

  verifyPlace(
    theme: string,
    grid: Grid,
    word: string,
    start: Vec,
    direction: Direction,
    topN = 50
  ) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "place",
        JSON.stringify({ theme, grid: grid.serialize(), word, start, direction, topN }),
        this.themeWorkerId
      );
    });
  }

  finishGrid(theme: string, grid: Grid, topN = 50) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "finish",
        JSON.stringify({ theme, grid: grid.serialize(), topN }),
        this.themeWorkerId
      );
    });
  }

  nextPlacement(theme: string, grid: Grid, topN = 50, skipped: number[] = []) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "next",
        JSON.stringify({ theme, grid: grid.serialize(), topN, skipped }),
        this.themeWorkerId
      );
    });
  }

  /** `avoid`: fills the user has already seen, to get another one. */
  deepenGrid(theme: string, grid: Grid, topN = 50, budget = 5000, avoid: Placement[][] = []) {
    this.loadingPromise.then(() => {
      this._postMessage(
        "deepen",
        JSON.stringify({ theme, grid: grid.serialize(), topN, budget, avoid }),
        this.themeWorkerId
      );
    });
  }

  /**
   * The theme's vocabulary for a `rows × cols` grid (near-duplicates removed):
   * the top `n`, or with `perBand` up to that many words per length band.
   * `picks` broaden the search around the `seeds` they are close to.
   */
  themeVocabulary(seeds: string[], picks: string[], rows: number, cols: number, n = 40, perBand = 0) {
    this.loadingPromise.then(() => {
      this._postMessage("vocab", JSON.stringify({ seeds, picks, rows, cols, n, perBand }), this.themeWorkerId);
    });
  }

  /** Build a grid around the picked theme words (pack → shape → proven fillable). */
  constructTheme(request: ConstructThemeRequest) {
    this.loadingPromise.then(() => {
      this._postMessage("construct", JSON.stringify(request), this.themeWorkerId);
    });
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
    return this.loadingPromise.then(() =>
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
    return this.loadingPromise.then(() =>
      this.getDeepPool().exploreUnblocks(grid, options)
    );
  }

  /**
   * Rearranged layouts that make the grid fillable, best first: for a grid no
   * single edit can fix ({@link exploreUnblocks} found nothing). Takes ~12 s.
   */
  repairLayout(grid: Grid): Promise<UnblockSolution[]> {
    return this.loadingPromise.then(() => this.getDeepPool().repairLayout(grid));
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

  _postMessage(type: string, data: string, workerId: number) {
    if (this.busy[workerId]) {
      this.queues[workerId].push({ type, data });
      this.flagsArray[0] = 1;
      return;
    }
    this.busy[workerId] = true;
    this.flagsArray[0] = 0;
    const ww =
      workerId === this.suggestionWorkerId
        ? this.suggestionWorker
        : workerId === this.searchWorkerId
        ? this.searchWorker
        : workerId === this.themeWorkerId
        ? this.themeWorker
        : this.definitionWorker;
    this.loadingPromise.then(() => {
      try {
        ww.postMessage({ type, data });
      } catch (err) {
        this.busy[workerId] = false;
        console.error(
          `[worker] ${["search", "suggestion", "definition", "theme"][workerId]} postMessage("${type}") failed:`,
          err
        );
      }
    });
  }

  onMessage(workerId: number, event: MessageEvent) {
    const { type, data } = event.data;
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
    const job = queue.shift();
    if (!job) return;
    // remove all jobs of the same type
    this.queues[workerId] = queue.filter((q) => q.type !== job.type);
    this._postMessage(job.type, job.data, workerId);
  }

  destroy() {
    this.suggestionWorker.terminate();
    this.searchWorker.terminate();
    this.definitionWorker.terminate();
    this.themeWorker.terminate();
    this.destroyPool();
    this.removeAllListeners();
  }

  private _loadThemeVectors(locale: string) {
    // Never rank this locale's words with the previous locale's vectors.
    this.themeWorker.postMessage({ clearVectors: true });
    fetch(assetUrl(`/${locale}.vec.bin`))
      .then((response) => {
        if (!response.ok) {
          throw new Error(`no embedding asset for ${locale}`);
        }
        return response.arrayBuffer();
      })
      .then((buffer) => {
        // The user switched language again while this was downloading.
        if (this.locale !== locale) return;
        // An SPA fallback answers a missing file with index.html and a 200.
        if (!isVectorAsset(buffer)) {
          throw new Error(`no embedding asset for ${locale}`);
        }
        this.themeWorker.postMessage({ type: "loaded", buffer }, [buffer]);
      })
      .catch((err) =>
        console.warn("[worker] theme vectors unavailable:", err.message || err)
      );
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
            definitions: string;
            morphoMap: string;
            frequencies: Uint8Array | null;
          }>((resolve, reject) => {
            fflate.unzip(new Uint8Array(data), (err, decompressed) => {
              if (err) {
                return reject(err);
              }
              // The morphology map is `morphalou-map.txt` for fr-fr (built
              // from Morphalou) and `morpho-map.txt` for a locale built from a
              // UD treebank (es-es, en-en). A locale without either gets no
              // lemma fallback, which the resolver tolerates.
              const morphoEntry =
                decompressed["morpho-map.txt"] ?? decompressed["morphalou-map.txt"];
              return resolve({
                words: new TextDecoder()
                  .decode(decompressed["dico.txt"])
                  .trim()
                  .split(","),
                definitions: new TextDecoder()
                  .decode(decompressed["definitions.txt"])
                  .trim(),
                morphoMap: morphoEntry
                  ? new TextDecoder().decode(morphoEntry).trim()
                  : "",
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
    const worker =
      workerId === this.suggestionWorkerId
        ? this.suggestionWorker
        : workerId === this.searchWorkerId
        ? this.searchWorker
        : workerId === this.themeWorkerId
        ? this.themeWorker
        : this.definitionWorker;
    const name = ["search", "suggestion", "definition", "theme"][workerId];
    return new Promise<T>((resolve, reject) => {
      const listenner = (evt: MessageEvent) => {
        if (evt.data.type === event) {
          worker.removeEventListener("message", listenner);
          worker.removeEventListener("error", onError);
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
        worker.postMessage(data);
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

  setLocale(locale: string) {
    if (this.locale === locale)
      return this.loadingPromise.then(() => {
        this.emit("locale-changed");
      });
    this.locale = locale;
    this.emit("start-locale-change");
    this._loadThemeVectors(locale);
    this.loadingPromise = Promise.all([
      this._fetchLocale(locale),
      api.db.getWords() as Promise<string[]>,
      api.db.getBannedWords() as Promise<string[]>,
    ])
      .then(([{ words, definitions, morphoMap, frequencies }, userWords, bannedWords]) => {
      // The user switched language again while this one was downloading: its
      // dictionary must not replace the newer one. Wait for that load instead.
      if (this.locale !== locale) return this.loadingPromise;
      for (let i = 0; i < userWords.length; i++) {
        words.push(userWords[i]);
      }
      // The deep pool, when it exists, must index the same dictionary as the
      // always-on workers. A pool that has not been created yet reads this on
      // creation, so a session that never asks for a proof never pays for it.
      this.dictionary = { words, bannedWords, autoBanned: offensiveWords(locale), frequencies };
      this.spacedForms = buildSpacedForms(words);
      this.displayForms = buildDisplayForms(words);
      setDisplayForms(this.displayForms);
      this.deepPool?.setDictionary(this.dictionary);
      return Promise.all([
        this.promisifiedCall(
          {
            words,
            bannedWords,
          },
          this.searchWorkerId,
          "loaded"
        ),
        this.promisifiedCall(
          {
            words,
            flags: this.flagsBuffer,
            bannedWords,
            // Only the suggestion worker ranks words for a human to read; the
            // search / deep / theme workers keep taking the plain word list.
            frequencies,
          },
          this.suggestionWorkerId,
          "loaded"
        ),
        this.promisifiedCall(
          {
            definitions,
            morphoMap,
            // The definition worker resolves clues per locale (closed-class
            // tables, note wording, POS model): it needs to know which one.
            locale,
          },
          this.definitionWorkerId,
          "loaded"
        ),
        this.promisifiedCall(
          {
            words,
            bannedWords,
            autoBanned: this.dictionary.autoBanned,
            // The theme worker generates grids (resolve / next / finish /
            // deepen / construct), so it ranks with knowability too.
            frequencies,
          },
          this.themeWorkerId,
          "loaded"
        ),
      ])
        .then(() =>
          this.promisifiedCall<[number, number][]>(
            {
              type: "distribution",
            },
            this.searchWorkerId,
            "distrib-result"
          )
        )
        .then((distribution) => {
          if (this.locale !== locale) return this.loadingPromise;
          this.distribution = distribution;
          return this.emit("locale-changed");
        });
    })
      .catch((err) => {
        if (this.locale !== locale) return this.loadingPromise;
        // Anything above (dictionary fetch, getWords, or a worker that never
        // reported "loaded") ends up here. Always settle loadingPromise and
        // fire locale-changed so the app doesn't hang forever.
        console.error("[worker] setLocale failed:", err);
        this.emit("locale-changed");
      });
    return this.loadingPromise;
  }

  /**
   * Add user words to the live dictionary and replay it to every worker.
   *
   * The worker-side `DictionaryIndex` is immutable, so "adding a word" is a full
   * rebuild: the whole word list is posted again to the search, suggestion and
   * theme workers (each answers `{ type: "loaded" }` once its index is rebuilt,
   * **measured 1.8-4.4 s (median 3.4 s) per worker** to normalise + index the
   * 460 464 fr-fr words, plus ~0.25 s to clone the list for each `postMessage`;
   * the rebuilds run in parallel, so the wall clock is roughly one of them) and to
   * the deep pool through {@link DeepPool.setDictionary}, which reloads existing
   * workers and replays lazily created ones. That cost is why this is a
   * user-initiated action and not something the editor does while typing.
   *
   * Runs *after* the current {@link loadingPromise}, so it can never interleave
   * with `setLocale` and leave a worker holding a dictionary that never existed;
   * it re-reads {@link dictionary} once it starts for the same reason. The theme
   * worker clears its `analyzeHand` cache in its `loaded` handler, which is
   * required: that cache is keyed on the grid only.
   *
   * Emits `start-locale-change` before a rebuild and points {@link loadingPromise}
   * at it, so every worker request queues behind the new index.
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
    const result = this.loadingPromise.then(() => {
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
      return this._replayDictionary(dictionary)
        .then(() => added)
        .finally(() => {
          // Fired on failure too, so nothing waits forever on a reload that
          // will never finish.
          this.emit("locale-changed");
        });
    });
    // Every request (`analyze`, `search`, `checkGrid`, deep…) chains on
    // `loadingPromise`: pointing it at the rebuild makes them wait for the new
    // index instead of answering from the old one. It never rejects, so one
    // failed reload does not break every later request.
    this.loadingPromise = result.then(
      () => undefined,
      () => undefined
    );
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
   * Re-feed the current dictionary to every worker that indexes one, and wait
   * for their acks. The definition worker has no dictionary, so it is skipped.
   */
  private _replayDictionary(dictionary: DeepDictionary): Promise<void> {
    const { words, bannedWords, autoBanned, frequencies } = dictionary;
    return Promise.all([
      this.promisifiedCall({ words, bannedWords }, this.searchWorkerId, "loaded"),
      this.promisifiedCall(
        { words, flags: this.flagsBuffer, bannedWords, frequencies },
        this.suggestionWorkerId,
        "loaded"
      ),
      this.promisifiedCall({ words, bannedWords, autoBanned, frequencies }, this.themeWorkerId, "loaded"),
    ]).then(() => {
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
