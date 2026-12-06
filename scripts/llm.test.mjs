/**
 * Unit tests for the shared LLM adapter (`scripts/lib/llm.mjs`).
 *
 * No network: `fetchImpl` is injected. What is pinned is the behaviour the
 * batch script leans on — thinking off (it is on by default and would multiply
 * the bill), JSON mode asked for, 429/5xx retried, a bad key never retried, and
 * an empty JSON-mode answer treated as a retry rather than as "no clues".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  LLMError,
  PRICES,
  PROVIDERS,
  backoffMs,
  chat,
  chatJson,
  estimateUsd,
  extractJson,
  formatUsd,
  isPeak,
  makeClient,
  pricesFor,
  providerFor,
  resolveApiKey,
  retryAfterMs,
} from "./lib/llm.mjs";

/** A fake `fetch` that replays `responses` one call at a time. */
function fakeFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    const next = responses.shift();
    if (!next) throw new Error("no scripted response left");
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      headers: { get: (name) => next.headers?.[name] ?? null },
      text: async () => next.text ?? "",
      json: async () => next.json,
    };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

const completion = (content, { prompt = 10, completionTokens = 20, cached = 0 } = {}) => ({
  status: 200,
  json: {
    model: "deepseek-flash",
    choices: [{ message: { content }, finish_reason: "stop" }],
    usage: {
      prompt_tokens: prompt,
      completion_tokens: completionTokens,
      prompt_cache_hit_tokens: cached,
    },
  },
});

const messages = [{ role: "user", content: "json please" }];

test("one call sends the model, JSON mode and thinking disabled", async () => {
  const fetchImpl = fakeFetch([completion('{"definitions":[]}')]);
  const result = await chat({
    messages,
    apiKey: "sk-test",
    fetchImpl,
    baseUrl: "https://example.test/",
    json: true,
    maxTokens: 512,
    temperature: 0.3,
  });
  assert.equal(fetchImpl.calls.length, 1);
  const call = fetchImpl.calls[0];
  assert.equal(call.url, "https://example.test/chat/completions");
  assert.equal(call.headers.authorization, "Bearer sk-test");
  assert.equal(call.body.model, DEFAULT_MODEL);
  assert.deepEqual(call.body.thinking, { type: "disabled" });
  assert.deepEqual(call.body.response_format, { type: "json_object" });
  assert.equal(call.body.max_tokens, 512);
  assert.equal(call.body.temperature, 0.3);
  assert.equal(result.text, '{"definitions":[]}');
  assert.deepEqual(result.usage, { promptTokens: 10, completionTokens: 20, cachedTokens: 0 });
});

test("thinking on removes temperature and asks for the chain of thought", async () => {
  const fetchImpl = fakeFetch([completion("ok")]);
  await chat({ messages, apiKey: "k", fetchImpl, thinking: true, temperature: 0.9 });
  assert.deepEqual(fetchImpl.calls[0].body.thinking, { type: "enabled" });
  assert.equal(fetchImpl.calls[0].body.temperature, undefined);
});

test("429 and 5xx are retried, and the server's Retry-After is honoured", async () => {
  const fetchImpl = fakeFetch([
    { status: 429, headers: { "retry-after": "0" }, text: "slow down" },
    { status: 503, text: "unavailable" },
    completion("done"),
  ]);
  const retries = [];
  const result = await chat({
    messages,
    apiKey: "k",
    fetchImpl,
    retries: 3,
    baseDelayMs: 1,
    onRetry: (info) => retries.push(info.error.status),
  });
  assert.equal(result.text, "done");
  assert.equal(fetchImpl.calls.length, 3);
  assert.deepEqual(retries, [429, 503]);
});

test("a bad key is fatal and never retried", async () => {
  const fetchImpl = fakeFetch([{ status: 401, text: "invalid api key" }]);
  await assert.rejects(
    () => chat({ messages, apiKey: "bad", fetchImpl, retries: 4, baseDelayMs: 1 }),
    (error) => {
      assert.ok(error instanceof LLMError);
      assert.equal(error.fatal, true);
      assert.equal(error.retryable, false);
      assert.equal(error.status, 401);
      assert.match(error.body, /invalid api key/);
      return true;
    }
  );
  assert.equal(fetchImpl.calls.length, 1);
});

test("a network error and an empty completion are retried", async () => {
  const fetchImpl = fakeFetch([
    new Error("ECONNRESET"),
    completion("   "),
    completion("finally"),
  ]);
  const result = await chat({ messages, apiKey: "k", fetchImpl, retries: 3, baseDelayMs: 1 });
  assert.equal(result.text, "finally");
  assert.equal(fetchImpl.calls.length, 3);
});

test("retries exhausted rethrows the last error", async () => {
  const fetchImpl = fakeFetch([
    { status: 500, text: "boom" },
    { status: 500, text: "boom" },
  ]);
  await assert.rejects(
    () => chat({ messages, apiKey: "k", fetchImpl, retries: 1, baseDelayMs: 1 }),
    /HTTP 500/
  );
  assert.equal(fetchImpl.calls.length, 2);
});

test("chatJson salvages a fenced object and retries an unparsable answer", async () => {
  const fenced = fakeFetch([completion('```json\n{"definitions":[{"word":"CHAT","clues":["FÉLIN"]}]}\n```')]);
  const parsed = await chatJson({ messages, apiKey: "k", fetchImpl: fenced });
  assert.deepEqual(parsed.value.definitions[0].clues, ["FÉLIN"]);

  const retried = fakeFetch([completion("je ne peux pas"), completion('{"definitions":[]}')]);
  const second = await chatJson({ messages, apiKey: "k", fetchImpl: retried });
  assert.deepEqual(second.value, { definitions: [] });
  assert.equal(retried.calls.length, 2);
});

test("extractJson takes a bare object, a fence and a chatty answer", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Voici :\n{"a":1}\nVoilà.'), { a: 1 });
  assert.throws(() => extractJson("rien du tout"), /not a JSON object/);
  assert.throws(() => extractJson(""), /not a JSON object/);
});

test("estimateUsd follows the published per-token rates, and says n/a when unknown", () => {
  // 1M input + 1M output at peak flash = $0.30 + $1.20
  assert.equal(estimateUsd("deepseek-flash", { promptTokens: 1e6, completionTokens: 1e6 }, { peak: true }).toFixed(2), "1.50");
  assert.equal(estimateUsd("deepseek-flash", { promptTokens: 1e6, completionTokens: 1e6 }, { peak: false }).toFixed(2), "0.75");
  // cached input is billed at the cache-hit rate
  assert.equal(
    estimateUsd("deepseek-flash", { promptTokens: 1e6, cachedTokens: 1e6, completionTokens: 0 }, { peak: false }).toFixed(4),
    "0.0030"
  );
  // OpenAI has no peak schedule: one rate set, $0.15 in / $0.60 out / $0.075 cached
  assert.equal(estimateUsd("gpt-4o-mini", { promptTokens: 1e6, completionTokens: 1e6 }, { peak: true }).toFixed(2), "0.75");
  assert.equal(
    estimateUsd("gpt-4o-mini", { promptTokens: 1e6, cachedTokens: 1e6 }, { peak: false }).toFixed(3),
    "0.075"
  );
  // a model with no published price is not guessed at
  assert.equal(estimateUsd("some-new-model", { promptTokens: 1e6, completionTokens: 1e6 }), null);
  assert.equal(formatUsd(null), "n/a");
  assert.equal(formatUsd(0.4231), "$0.42");
  assert.ok(PRICES["deepseek-flash"].peakRates.output > PRICES["deepseek-flash"].rates.output);
  assert.equal(pricesFor("gpt-4o-mini", { peak: true }).input, pricesFor("gpt-4o-mini").input);
  assert.equal(DEFAULT_BASE_URL, "https://api.deepseek.com");
});

test("the providers are a registry, and a typo fails loudly", () => {
  assert.equal(PROVIDERS.deepseek.apiKeyEnv, "DEEPSEEK_API_KEY");
  assert.equal(PROVIDERS.openai.apiKeyEnv, "OPENAI_API_KEY");
  // OpenAI's chat completions live under /v1; DeepSeek takes the host alone
  assert.equal(providerFor("openai").baseUrl, "https://api.openai.com/v1");
  assert.equal(providerFor().id, "deepseek");
  assert.throws(() => providerFor("gpt5"), /unknown provider/);
  assert.equal(isPeak(new Date("2026-12-07T02:00:00Z"), "openai"), false); // no peak schedule
  assert.equal(isPeak(new Date("2026-12-07T02:00:00Z"), "deepseek"), true);
});

test("OpenAI gets neither DeepSeek's thinking flag nor its base URL", async () => {
  const fetchImpl = fakeFetch([completion("ok")]);
  await chat({ messages, apiKey: "sk-openai", provider: "openai", fetchImpl, json: true });
  const call = fetchImpl.calls[0];
  assert.equal(call.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(call.body.model, "gpt-4o-mini");
  assert.equal("thinking" in call.body, false);
  assert.deepEqual(call.body.response_format, { type: "json_object" });
  // DeepSeek keeps its own flag and default model
  const deepseek = fakeFetch([completion("ok")]);
  await chat({ messages, apiKey: "k", fetchImpl: deepseek });
  assert.deepEqual(deepseek.calls[0].body.thinking, { type: "disabled" });
  assert.equal(deepseek.calls[0].body.model, "deepseek-flash");
});

test("peak hours are DeepSeek's UTC windows, weekdays only", () => {
  // 2026-12-07 is a Monday
  assert.equal(isPeak(new Date("2026-12-07T02:00:00Z")), true);
  assert.equal(isPeak(new Date("2026-12-07T08:30:00Z")), true);
  assert.equal(isPeak(new Date("2026-12-07T05:00:00Z")), false);
  assert.equal(isPeak(new Date("2026-12-07T12:00:00Z")), false);
  assert.equal(isPeak(new Date("2026-12-06T02:00:00Z")), false); // Sunday
});

test("backoff grows, stays capped and honours a longer Retry-After", () => {
  assert.ok(backoffMs(0, { baseDelayMs: 1000 }) <= 1300);
  assert.ok(backoffMs(4, { baseDelayMs: 1000 }) <= 30_000);
  assert.ok(backoffMs(2, { baseDelayMs: 1000, retryAfterMs: 20_000 }) >= 20_000);
  assert.equal(retryAfterMs({ get: () => "3" }), 3000);
  assert.equal(retryAfterMs({ get: () => null }), 0);
});

test("resolveApiKey reads the provider's own variable", () => {
  const saved = { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY, OPENAI_API_KEY: process.env.OPENAI_API_KEY };
  try {
    assert.equal(resolveApiKey({ explicit: "sk-explicit" }), "sk-explicit");
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.OPENAI_API_KEY;
    assert.throws(() => resolveApiKey(), (error) => {
      assert.ok(error instanceof LLMError);
      assert.equal(error.fatal, true);
      assert.match(error.message, /DEEPSEEK_API_KEY/);
      return true;
    });
    assert.throws(() => resolveApiKey({ provider: "openai" }), /OPENAI_API_KEY/);
    process.env.DEEPSEEK_API_KEY = "sk-env";
    process.env.OPENAI_API_KEY = "sk-openai-env";
    assert.equal(resolveApiKey(), "sk-env");
    assert.equal(resolveApiKey({ provider: "openai" }), "sk-openai-env");
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("makeClient binds the credentials, the provider and the model once", async () => {
  const fetchImpl = fakeFetch([
    completion("a"),
    completion('{"definitions":[{"word":"CHAT","clues":["FÉLIN"]}]}'),
  ]);
  const client = makeClient({
    apiKey: "sk-test",
    provider: "openai",
    fetchImpl,
    baseUrl: "https://example.test",
  });
  assert.equal(client.model, "gpt-4o-mini"); // the provider's default
  assert.equal(client.provider, "openai");
  assert.equal((await client.chat({ messages })).text, "a");
  assert.deepEqual((await client.chatJson({ messages })).value.definitions[0].clues, ["FÉLIN"]);
  assert.equal(fetchImpl.calls.length, 2);
});
