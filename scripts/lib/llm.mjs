/**
 * A tiny OpenAI-compatible chat adapter, used by the **build-time** clue passes
 * and shaped so the future BYOK client adapter (C4 in
 * `.agents/plans/definitions-improvements.md`) can mirror it.
 *
 * Only the pieces a batch script needs: one POST per call, JSON mode,
 * `temperature 0`, thinking **off** (it is on by default on the current models
 * and would multiply the cost of a 6 000-request pass), retries with exponential
 * backoff on 429/5xx/network/empty answers, and a per-model cost estimate.
 *
 * Providers: `deepseek` (`https://api.deepseek.com`, cheap `deepseek-flash`) and
 * `openai` (`https://api.openai.com/v1`, cheap `gpt-4o-mini`). Both speak the
 * same OpenAI chat-completions wire format, so one adapter covers them; what
 * differs is the key variable, the base URL, and **which flags are legal** —
 * DeepSeek's `thinking: {type}` is rejected by OpenAI, so it is only sent to a
 * provider that has it (`PROVIDERS[provider].thinkingParam`).
 *
 * Prices (per 1M tokens, verified 2026-12-05 on
 * https://api-docs.deepseek.com/quick_start/pricing/ and
 * https://openai.com/api/pricing/) live in `PRICES` — they move, so they are
 * informational only, and an unknown model simply reports "n/a".
 *
 * No dependency: `fetch` is Node 22's. Nothing here logs, so the caller owns
 * the progress output; every failure is an {@link LLMError} it can surface.
 *
 * Usage:
 *   import { makeClient, resolveApiKey } from "./lib/llm.mjs";
 *   const client = makeClient({ apiKey: resolveApiKey(), model: "deepseek-flash" });
 *   const { text, usage } = await client.chat({ messages, json: true });
 */

/**
 * The providers this repo can call. Both speak OpenAI chat completions; the
 * differences are the credential, the base URL, the cheap default model, and the
 * provider-specific parameters (`thinkingParam`, which only DeepSeek has) plus
 * whether the vendor halves the price off-peak (`peakPricing`).
 *
 * A base URL ends where `/chat/completions` is appended: DeepSeek takes the host
 * alone, OpenAI needs the `/v1` segment.
 */
export const PROVIDERS = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"],
    thinkingParam: true,
    peakPricing: true,
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o"],
    thinkingParam: false,
    peakPricing: false,
  },
};

export const DEFAULT_PROVIDER = "deepseek";

/** OpenAI-format base URL of the default provider. */
export const DEFAULT_BASE_URL = PROVIDERS[DEFAULT_PROVIDER].baseUrl;

/** The cheap default model. */
export const DEFAULT_MODEL = PROVIDERS[DEFAULT_PROVIDER].defaultModel;

/** Resolve a provider id (throws a readable error on a typo). */
export function providerFor(id = DEFAULT_PROVIDER) {
  const provider = PROVIDERS[id];
  if (!provider) {
    throw new LLMError(
      `unknown provider "${id}": use one of ${Object.keys(PROVIDERS).join(", ")}`,
      { fatal: true }
    );
  }
  return provider;
}

/**
 * USD per 1M tokens, per model. `rates` is the base (off-peak, for a vendor that
 * has peak pricing) rate set; `peakRates` only exists where the vendor charges
 * more at peak (DeepSeek). An unknown model has no entry, and cost reporting
 * says "n/a" rather than inventing a number.
 */
export const PRICES = {
  "deepseek-flash": {
    rates: { input: 0.15, cachedInput: 0.003, output: 0.6 },
    peakRates: { input: 0.3, cachedInput: 0.006, output: 1.2 },
  },
  // the legacy alias of `deepseek-flash`, billed the same
  "deepseek-chat": {
    rates: { input: 0.15, cachedInput: 0.003, output: 0.6 },
    peakRates: { input: 0.3, cachedInput: 0.006, output: 1.2 },
  },
  "deepseek-v4-pro": {
    rates: { input: 0.66, cachedInput: 0.022, output: 1.98 },
    peakRates: { input: 1.32, cachedInput: 0.044, output: 3.96 },
  },
  "gpt-4o-mini": {
    rates: { input: 0.15, cachedInput: 0.075, output: 0.6 },
  },
};

/** HTTP statuses worth another attempt. 401/400 are not. */
const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504]);

/** One typed failure, so a batch can decide to retry, skip or abort. */
export class LLMError extends Error {
  /**
   * @param {string} message
   * @param {object} [meta]
   * @param {number} [meta.status] HTTP status, when the failure is an HTTP one
   * @param {string} [meta.body] first bytes of the response body, for the report
   * @param {boolean} [meta.retryable] whether the caller should try again
   * @param {boolean} [meta.fatal] the run cannot continue (bad key, bad model)
   */
  constructor(message, { status, body, retryable = false, fatal = false, retryAfter = 0, cause } = {}) {
    super(message);
    this.name = "LLMError";
    this.status = status;
    this.body = body;
    this.retryable = retryable;
    this.fatal = fatal;
    /** Server-requested wait before the next attempt, in ms. */
    this.retryAfter = retryAfter;
    this.cause = cause;
  }
}

/**
 * The API key of a provider: `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` (never
 * committed — same pattern as `scripts/api-key.mjs`), or an explicit value from
 * `--api-key`. The message tells the operator exactly what to do, because this
 * is the one error everyone hits first.
 */
export function resolveApiKey({ provider = DEFAULT_PROVIDER, explicit = "" } = {}) {
  const resolved = providerFor(provider);
  const key = (explicit || process.env[resolved.apiKeyEnv] || "").trim();
  if (!key) {
    throw new LLMError(
      `no ${resolved.label} API key: export ${resolved.apiKeyEnv}=… (or pass --api-key), ` +
        "then re-run. The cache keeps the words already generated, so a " +
        "restarted run costs nothing for them.",
      { fatal: true }
    );
  }
  return key;
}

/**
 * DeepSeek's peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday to Friday
 * (Chinese public holidays excluded, which this does not model). Off-peak is
 * half price, which matters for a 6 000-request batch. Other providers ignore
 * this: they have no peak schedule in `PRICES`.
 */
export function isPeak(date = new Date(), provider = DEFAULT_PROVIDER) {
  if (!providerFor(provider).peakPricing) return false;
  const day = date.getUTCDay(); // 0 = Sunday
  if (day === 0 || day === 6) return false;
  const hour = date.getUTCHours();
  return hour >= 1 && hour < 4 ? true : hour >= 6 && hour < 10;
}

/** The rate set of a model, or null when the vendor price is unknown. */
export function pricesFor(model, { peak = isPeak() } = {}) {
  const entry = PRICES[model];
  if (!entry) return null;
  return peak && entry.peakRates ? entry.peakRates : entry.rates;
}

/**
 * Estimated USD for one call or a whole run, or `null` when the model has no
 * published price here (a new model should report "n/a", not a wrong number).
 *
 * @param {string} model
 * @param {{promptTokens?: number, completionTokens?: number, cachedTokens?: number}} usage
 * @param {{peak?: boolean}} [options]
 */
export function estimateUsd(model, usage, { peak = isPeak() } = {}) {
  const rates = pricesFor(model, { peak });
  if (!rates) return null;
  const promptTokens = usage.promptTokens ?? 0;
  const cachedTokens = Math.min(usage.cachedTokens ?? 0, promptTokens);
  const freshTokens = promptTokens - cachedTokens;
  const outputTokens = usage.completionTokens ?? 0;
  return (
    (freshTokens * rates.input + cachedTokens * rates.cachedInput + outputTokens * rates.output) /
    1_000_000
  );
}

/** `$0.42`, or `n/a` when the price is unknown. */
export function formatUsd(value) {
  return typeof value === "number" && Number.isFinite(value) ? `$${value.toFixed(2)}` : "n/a";
}

/** One chat message. */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Backoff before attempt `attempt` (0-based): 1 s, 2 s, 4 s… with ±20 % jitter,
 * capped at 30 s. A server `Retry-After` (seconds) wins when it is longer.
 */
export function backoffMs(attempt, { baseDelayMs = 1000, retryAfterMs = 0 } = {}) {
  const base = Math.min(30_000, baseDelayMs * 2 ** attempt);
  const jitter = base * (Math.random() * 0.4 - 0.2);
  return Math.max(retryAfterMs, Math.round(base + jitter));
}

/** Parse `Retry-After` (seconds or HTTP date) into milliseconds, or 0. */
export function retryAfterMs(headers) {
  const header = headers?.get?.("retry-after");
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

/**
 * Tolerant JSON extraction: JSON mode should return one clean object, but a
 * fenced or chatty answer is cheap to salvage and the alternative is losing a
 * whole batch. Throws when nothing parses.
 */
export function extractJson(text) {
  const raw = String(text ?? "");
  const trimmed = raw.trim();
  const attempts = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) attempts.push(fenced[1].trim());
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) attempts.push(trimmed.slice(start, end + 1));
  for (const candidate of attempts) {
    if (!candidate) continue;
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === "object") return value;
    } catch {
      // try the next shape
    }
  }
  throw new Error(`not a JSON object: ${raw.slice(0, 200)}`);
}

/**
 * One chat completion, retrying what is worth retrying.
 *
 * @param {object} options
 * @param {{role: string, content: string}[]} options.messages
 * @param {string} [options.apiKey] required (see {@link resolveApiKey})
 * @param {string} [options.provider] `deepseek` (default) or `openai`
 * @param {string} [options.model] defaults to the provider's cheap model
 * @param {string} [options.baseUrl] defaults to the provider's URL
 * @param {number} [options.temperature] ignored when `thinking` is on
 * @param {number} [options.maxTokens] guards JSON mode against truncation
 * @param {boolean} [options.json] `response_format: {type:"json_object"}`
 * @param {boolean} [options.thinking] DeepSeek defaults to **on**; off here
 * @param {number} [options.retries] extra attempts after a retryable failure
 * @param {number} [options.baseDelayMs]
 * @param {number} [options.timeoutMs] per attempt
 * @param {typeof fetch} [options.fetchImpl] injectable for tests
 * @param {(info: {attempt: number, delayMs: number, error: LLMError}) => void} [options.onRetry]
 * @returns {Promise<{text: string, usage: {promptTokens: number, completionTokens: number, cachedTokens: number}, model: string, finishReason: string}>}
 */
export async function chat({
  messages,
  apiKey,
  provider = DEFAULT_PROVIDER,
  model,
  baseUrl,
  temperature = 0,
  maxTokens = 4096,
  json = false,
  thinking = false,
  retries = 4,
  baseDelayMs = 1000,
  timeoutMs = 180_000,
  fetchImpl = globalThis.fetch,
  onRetry,
}) {
  if (!apiKey) throw new LLMError("chat() needs an apiKey", { fatal: true });
  if (!Array.isArray(messages) || !messages.length) {
    throw new LLMError("chat() needs messages", { fatal: true });
  }
  const resolved = providerFor(provider);
  const modelId = model || resolved.defaultModel;
  const url = `${(baseUrl || resolved.baseUrl).replace(/\/+$/, "")}/chat/completions`;
  const body = {
    model: modelId,
    messages,
    stream: false,
    max_tokens: maxTokens,
  };
  if (resolved.thinkingParam) {
    // DeepSeek enables the chain of thought by default; a clue batch wants the
    // answer only. `temperature` is ignored in thinking mode, so it is only
    // meaningful because this is off. OpenAI rejects the parameter outright,
    // hence the guard.
    body.thinking = { type: thinking ? "enabled" : "disabled" };
  }
  if (!thinking) body.temperature = temperature;
  if (json) body.response_format = { type: "json_object" };

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const delayMs = backoffMs(attempt - 1, {
        baseDelayMs,
        retryAfterMs: lastError?.retryAfter ?? 0,
      });
      if (onRetry) onRetry({ attempt, delayMs, error: lastError });
      await sleep(delayMs);
    }
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      lastError = new LLMError(`network error: ${cause?.message ?? cause}`, {
        retryable: true,
        cause,
      });
      continue;
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const retryable = RETRYABLE_STATUS.has(response.status);
      lastError = new LLMError(
        `HTTP ${response.status}${text ? `: ${text.slice(0, 300)}` : ""}`,
        {
          status: response.status,
          body: text.slice(0, 2000),
          retryable,
          fatal: new Set([401, 402, 403]).has(response.status),
          retryAfter: retryAfterMs(response.headers),
        }
      );
      if (!retryable) throw lastError;
      continue;
    }

    let parsed;
    try {
      parsed = await response.json();
    } catch (cause) {
      lastError = new LLMError("the response was not JSON", { retryable: true, cause });
      continue;
    }
    const choice = parsed?.choices?.[0];
    const text = String(choice?.message?.content ?? "");
    // JSON mode replaces unparsable output with spaces, so a blank body can
    // still arrive with `finish_reason: "stop"`: retry rather than accept it.
    if (!text.trim()) {
      lastError = new LLMError("empty completion", {
        retryable: true,
        body: JSON.stringify(parsed).slice(0, 2000),
      });
      continue;
    }
    const usage = parsed?.usage ?? {};
    return {
      text,
      finishReason: choice?.finish_reason ?? "",
      model: parsed?.model ?? modelId,
      usage: {
        promptTokens: usage.prompt_tokens ?? 0,
        completionTokens: usage.completion_tokens ?? 0,
        cachedTokens:
          usage.prompt_cache_hit_tokens ??
          usage.prompt_tokens_details?.cached_tokens ??
          0,
      },
    };
  }
  throw lastError;
}

/**
 * {@link chat} + JSON parsing, retrying a parse failure (`parseRetries` extra
 * calls) because JSON mode can legally answer with spaces.
 *
 * @returns {Promise<{value: object, usage: object, text: string, model: string}>}
 */
export async function chatJson(options) {
  const parseRetries = options.parseRetries ?? 2;
  let lastError;
  for (let attempt = 0; attempt <= parseRetries; attempt++) {
    const result = await chat({ ...options, json: true });
    try {
      return { ...result, value: extractJson(result.text) };
    } catch (cause) {
      lastError = new LLMError(`unparsable JSON answer (attempt ${attempt + 1})`, {
        retryable: true,
        body: result.text.slice(0, 2000),
        cause,
      });
    }
  }
  throw lastError;
}

/**
 * Bind the credentials and model once, then call `chat`/`chatJson` without
 * repeating them — the shape the BYOK client adapter would mirror, and what the
 * batch loop uses.
 *
 * @param {object} defaults accepted by {@link chat}
 */
export function makeClient(defaults) {
  const provider = providerFor(defaults.provider ?? DEFAULT_PROVIDER);
  const bound = { ...defaults, provider: provider.id, model: defaults.model || provider.defaultModel };
  const call = (options) => chat({ ...bound, ...options });
  return {
    provider: provider.id,
    model: bound.model,
    chat: call,
    chatJson: (options) => chatJson({ ...bound, ...options }),
  };
}
