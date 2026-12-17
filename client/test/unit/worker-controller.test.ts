import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { Grid } from "grid";

vi.mock("../../src/api", () => ({
  api: { db: { getWords: async () => ["PERSO"], getBannedWords: async () => [] } },
}));

/** The app's workers without a browser: they ack loads and answer requests. */
class FakeWorker {
  static all: FakeWorker[] = [];
  name: string;
  posted: any[] = [];
  private listeners: ((evt: any) => void)[] = [];
  constructor(url: URL | string) {
    this.name = String(url).match(/workers\/(\w+)/)![1];
    FakeWorker.all.push(this);
  }
  addEventListener(type: string, fn: (evt: any) => void) {
    if (type === "message") this.listeners.push(fn);
  }
  removeEventListener(_: string, fn: (evt: any) => void) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
  terminate() {}
  postMessage(message: any) {
    this.posted.push(message);
    const { type, loadId } = message;
    if (message.clearVectors) return;
    if (message.buffer) return this.reply({ type: "vectors-loaded" });
    if (type === "distribution") return this.reply({ type: "distrib-result", loadId, data: [[3, 1]] });
    if (loadId) return this.reply({ type: "loaded", loadId });
    this.reply({ type: `${type}-result`, data: message.data });
  }
  private reply(data: any) {
    setTimeout(() => [...this.listeners].forEach((fn) => fn({ data })));
  }
  get requests() {
    return this.posted.map((m) => m.type).filter(Boolean);
  }
}

const worker = (name: string) => FakeWorker.all.find((w) => w.name === name)!;
const names = () => FakeWorker.all.map((w) => w.name).sort();
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

/** A dictionary whose first word names its locale. */
const zip = (locale: string) =>
  zipSync({
    "dico.txt": strToU8(`${locale === "fr-fr" ? "FRANCAIS" : "ENGLISH"},CHAT`),
    "definitions.txt": strToU8("CHAT,FÉLIN"),
  }).slice().buffer;
const ok = (body: ArrayBuffer) => ({ ok: true, arrayBuffer: async () => body });
const vectors = () => new TextEncoder().encode("MFVEC....").slice().buffer as ArrayBuffer;

let fetched: string[];
let fetchMock: ReturnType<typeof vi.fn>;
let controller: import("../../src/worker").WorkerController;

beforeEach(async () => {
  FakeWorker.all = [];
  fetched = [];
  fetchMock = vi.fn(async (url: string) => {
    fetched.push(url);
    return ok(url.endsWith(".vec.bin") ? vectors() : (zip(url.slice(1, 6)) as ArrayBuffer));
  });
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("crossOriginIsolated", false);
  vi.stubGlobal("isSecureContext", true);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.resetModules();
  controller = new (await import("../../src/worker")).WorkerController("fr-fr");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WorkerController", () => {
  it("loads nothing until a request comes, language change included", async () => {
    const changed = vi.fn();
    controller.on("start-locale-change", changed);
    await controller.setLocale("en-en");
    await settle();
    expect(FakeWorker.all).toEqual([]);
    expect(fetched).toEqual([]);
    expect(changed).not.toHaveBeenCalled();

    controller.checkGrid(new Grid(3, 3));
    await settle();
    expect(fetched).toEqual(["/en-en.zip"]);
    expect(worker("search").posted[0].words).toEqual(["ENGLISH", "CHAT", "PERSO"]);
  });

  it("loads only the worker that answers, and the vectors only for a theme", async () => {
    const analyzed = vi.fn();
    controller.on("analyze-result", analyzed);
    controller.analyze(new Grid(3, 3));
    controller.nextPlacement("", new Grid(3, 3));
    await settle();
    expect(names()).toEqual(["theme"]);
    expect(fetched).toEqual(["/fr-fr.zip"]);
    expect(analyzed).toHaveBeenCalledTimes(1);

    controller.nextPlacement("mer", new Grid(3, 3));
    await settle();
    expect(fetched).toEqual(["/fr-fr.zip", "/fr-fr.vec.bin"]);
    const order = worker("theme").posted.map((m) => (m.buffer ? "vectors" : m.type ?? "words"));
    expect(order).toEqual(["words", "analyze", "next", "vectors", "next"]);
  });

  it("keeps the user's clues until the definition worker loads", async () => {
    controller.setUserDefinitions(new Map([["CHAT", new Set(["MINET"])]]));
    await settle();
    expect(FakeWorker.all).toEqual([]);

    controller.searchDefinition(["CHAT"]);
    await settle();
    expect(names()).toEqual(["definition"]);
    // The worker downloads its own data: nothing is fetched on this thread.
    expect(fetched).toEqual([]);
    expect(worker("definition").posted[0]).toMatchObject({
      locale: "fr-fr",
      url: "/fr-fr.zip",
      userDefinitions: JSON.stringify([["CHAT", ["MINET"]]]),
    });
  });

  it("answers every clue lookup, but only the newest of the other queued requests", async () => {
    const found = vi.fn();
    controller.on("searchdefinition-result", found);
    ["A", "B", "C"].forEach((word) => controller.searchDefinition([word]));
    ["a", "b", "c"].forEach((word) => controller.searchWord(word));
    await settle();
    expect(found.mock.calls.map(([data]) => data)).toEqual(['["A"]', '["B"]', '["C"]']);
    expect(worker("search").posted.filter((m) => m.data).map((m) => m.data)).toEqual(["a", "c"]);
  });

  it("gets the distribution on demand, once", async () => {
    expect(await controller.getDistribution()).toEqual([[3, 1]]);
    await controller.getDistribution();
    expect(names()).toEqual(["search"]);
    expect(worker("search").requests).toEqual(["distribution"]);
  });

  it("reloads only the workers in use when the language changes", async () => {
    controller.checkGrid(new Grid(3, 3));
    await settle();
    const events: string[] = [];
    controller.on("start-locale-change", () => events.push("start"));
    controller.on("locale-changed", () => events.push("end"));
    await controller.setLocale("en-en");
    expect(events).toEqual(["start", "end"]);
    expect(names()).toEqual(["search"]);
    expect(worker("search").posted.at(-1).words[0]).toBe("ENGLISH");
  });

  it("ignores a dictionary that arrives after the language changed", async () => {
    let release = () => {};
    fetchMock.mockImplementationOnce(async (url: string) => {
      await new Promise<void>((resolve) => (release = resolve));
      return ok(zip(url.slice(1, 6)) as ArrayBuffer);
    });
    controller.checkGrid(new Grid(3, 3));
    const switched = controller.setLocale("en-en");
    await settle();
    release();
    await switched;
    await settle();
    const fed = worker("search").posted.filter((m) => m.words).map((m) => m.words[0]);
    expect(fed).toEqual(["ENGLISH"]);
    expect(worker("search").requests).toEqual(["check"]);
  });

  it("still answers when the dictionary fails, and retries later without looping", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, statusText: "down" });
    const checked = vi.fn();
    controller.on("check-result", checked);
    // What the editor does: ask again whenever a load ends.
    controller.on("locale-changed", () => controller.checkGrid(new Grid(3, 3)));
    controller.checkGrid(new Grid(3, 3));
    await settle();
    expect(checked).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(ok(zip("fr-fr") as ArrayBuffer));
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    controller.checkGrid(new Grid(3, 3));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(worker("search").posted.some((m) => m.words)).toBe(true);
  });

  it("feeds an added word to the workers in use", async () => {
    controller.checkGrid(new Grid(3, 3));
    await settle();
    expect(await controller.addWords(["sex"])).toEqual(["SEX"]);
    expect(names()).toEqual(["search"]);
    expect(worker("search").posted.filter((m) => m.words).at(-1).words).toContain("SEX");
  });
});
