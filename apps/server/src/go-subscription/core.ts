/** Pure contract for OpenCode Go's public usage/models endpoints.
 *
 * No I/O, no credentials, no clock: the same parse has to work in TypeScript
 * and in any other implementation. Everything crossing the boundary is
 * validated here; unknown or malformed fields are dropped, never guessed.
 * See https://opencode.ai/docs/console/go#usage and #models. */

export const GO_API_BASE = "https://opencode.ai/inference/go";
export const GO_USAGE_PATH = "/v1/usage";
export const GO_MODELS_PATH = "/v1/models";

/** Fixed, published example so costs are comparable between models. It is a
 *  reference, never a prediction of a real request or of the subscriber's bill. */
export const GO_REFERENCE_EXAMPLE = { input: 1_000_000, output: 250_000 } as const;

export const GO_ERROR_CODES = {
  invalid_usage: "go_usage_invalid",
  invalid_models: "go_models_invalid",
  request_failed: "go_request_failed",
} as const;

export class GoContractError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "GoContractError";
    this.code = code;
  }
}

export const GO_WINDOWS = ["rolling", "weekly", "monthly"] as const;
export type GoWindow = (typeof GO_WINDOWS)[number];
export type GoMeterStatus = "ok" | "rate-limited";

export interface GoUsageMeter {
  window: GoWindow;
  status: GoMeterStatus;
  /** Whole number 0..100, clamped. */
  percent: number;
  resetsAt: string;
}

export interface GoMonthlyLimit {
  go: number;
  goPlus: number;
  goTeams: number;
}

/** What a model costs on Go: token prices per 1M tokens and the plan's
 *  included monthly usage in US$. `null` means the model is free on Go. */
export interface GoModelCost {
  id: string;
  name: string;
  type: string;
  inputPrice?: number;
  outputPrice?: number;
  cacheReadPrice?: number;
  monthlyLimit?: GoMonthlyLimit | null;
  context?: number;
  /** US$ for GO_REFERENCE_EXAMPLE, computed only from published token prices. */
  referenceCost?: number;
}

export type GoState = "active" | "no_key" | "invalid_key" | "no_subscription" | "unavailable";

export interface GoSubscriptionSnapshot {
  state: GoState;
  checkedAt: string;
  usage: GoUsageMeter[];
  models: GoModelCost[];
  referenceExample: { input: number; output: number };
  /** Human-readable reason, always redacted: never contains a key or a raw upstream body. */
  error?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const nonNegative = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

/** `GET /v1/usage`: one meter per limit. A missing window is tolerated; a
 *  response without any valid meter is a contract error, not silent success. */
export function parseGoUsage(value: unknown): GoUsageMeter[] {
  const root = isRecord(value) ? value.usage : undefined;
  if (!isRecord(root)) throw new GoContractError(GO_ERROR_CODES.invalid_usage, "Falta el objeto usage.");
  const meters: GoUsageMeter[] = [];
  for (const window of GO_WINDOWS) {
    const raw = root[window];
    if (!isRecord(raw)) continue;
    const status = raw.status === "rate-limited" ? "rate-limited" : raw.status === "ok" ? "ok" : undefined;
    const percent = nonNegative(raw.percent);
    const resetsAt = asText(raw.resetsAt);
    if (!status || percent === undefined || !resetsAt) continue;
    meters.push({ window, status, percent: Math.min(100, Math.round(percent)), resetsAt });
  }
  if (!meters.length) throw new GoContractError(GO_ERROR_CODES.invalid_usage, "La respuesta de uso no tiene medidores válidos.");
  return meters;
}

/** `GET /v1/models`: OpenAI-shaped list. Chat models carry `cost.text.*` and
 *  `go.monthly_usage.{go,go-plus,go-teams}`. Decision/embedding models are kept
 *  too (they have list prices but no Go discount). */
export function parseGoModels(value: unknown): GoModelCost[] {
  const root = isRecord(value) ? value.data : undefined;
  if (!Array.isArray(root)) throw new GoContractError(GO_ERROR_CODES.invalid_models, "Falta la lista data.");
  const models: GoModelCost[] = [];
  for (const entry of root) {
    if (!isRecord(entry)) continue;
    const id = asText(entry.id);
    if (!id) continue;
    const name = asText(entry.name) ?? id;
    const type = asText(entry.type) ?? "chat";
    const costText = isRecord(entry.cost) && isRecord(entry.cost.text) ? entry.cost.text : undefined;
    const inputPart = costText && isRecord(costText.input) ? costText.input : undefined;
    const outputPart = costText && isRecord(costText.output) ? costText.output : undefined;
    const cachePart = inputPart && isRecord(inputPart.cache) ? inputPart.cache : undefined;
    const inputPrice = inputPart ? nonNegative(inputPart.price) : undefined;
    const outputPrice = outputPart ? nonNegative(outputPart.price) : undefined;
    const cacheReadPrice = cachePart ? nonNegative(cachePart.read) : undefined;
    const context = isRecord(entry.limit) ? nonNegative(entry.limit.context) : undefined;
    const go = isRecord(entry.go) ? entry.go.monthly_usage : undefined;
    const monthlyLimit = isRecord(go) ? {
      go: nonNegative(go.go) ?? 0,
      goPlus: nonNegative(go["go-plus"]) ?? 0,
      goTeams: nonNegative(go["go-teams"]) ?? 0,
    } : null;
    const referenceCost = inputPrice !== undefined && outputPrice !== undefined
      ? Number((inputPrice * (GO_REFERENCE_EXAMPLE.input / 1_000_000)
        + outputPrice * (GO_REFERENCE_EXAMPLE.output / 1_000_000)).toFixed(6))
      : undefined;
    models.push({ id, name, type, inputPrice, outputPrice, cacheReadPrice, monthlyLimit, context, referenceCost });
  }
  if (!models.length) throw new GoContractError(GO_ERROR_CODES.invalid_models, "La lista de modelos está vacía.");
  return models;
}
