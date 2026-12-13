/** I/O edge for the Go subscription: the only place the local Go key is used.
 *
 * The key comes from OpenCode's own auth store (already on this computer), is
 * sent only to opencode.ai, and never appears in a response, a log or an error
 * message. All parsing decisions live in ./core.ts. */

import {
  GO_API_BASE, GO_MODELS_PATH, GO_USAGE_PATH, GO_REFERENCE_EXAMPLE,
  parseGoModels, parseGoUsage, type GoModelCost, type GoState,
  type GoSubscriptionSnapshot, type GoUsageMeter,
} from "./core.js";

const MAX_BYTES = 2_000_000;

export interface FetchGoSnapshotOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

interface UpstreamAnswer {
  status: number;
  body?: unknown;
}

async function readBody(response: Response): Promise<unknown> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error("Respuesta demasiado grande.");
  const raw = await response.text();
  if (raw.length > MAX_BYTES) throw new Error("Respuesta demasiado grande.");
  try { return JSON.parse(raw) as unknown; } catch { throw new Error("JSON inválido."); }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Only known, fixed codes are mapped to text. The upstream body is never
 *  forwarded: it could contain the key or account details. */
function authErrorCode(body: unknown): string | undefined {
  const error = isRecord(body) ? body.error : undefined;
  const code = isRecord(error) ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

export async function fetchGoSnapshot(options: FetchGoSnapshotOptions): Promise<GoSubscriptionSnapshot> {
  const base = (options.baseUrl ?? GO_API_BASE).replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const checkedAt = new Date(now()).toISOString();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    Accept: "application/json",
    "User-Agent": "OpenWork/1.0",
  };
  const get = async (path: string): Promise<UpstreamAnswer> => {
    const response = await fetchImpl(`${base}${path}`, {
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    let body: unknown;
    try { body = await readBody(response); } catch { body = undefined; }
    return { status: response.status, body };
  };

  const [usageAnswer, modelsAnswer] = await Promise.allSettled([get(GO_USAGE_PATH), get(GO_MODELS_PATH)]);
  const usage = usageAnswer.status === "fulfilled" ? usageAnswer.value : undefined;
  const models = modelsAnswer.status === "fulfilled" ? modelsAnswer.value : undefined;

  let state: GoState = "active";
  let meters: GoUsageMeter[] = [];
  let error: string | undefined;
  if (usageAnswer.status === "rejected" || modelsAnswer.status === "rejected" && !usage) state = "unavailable";
  else if (!usage || usage.status === 401) {
    state = "invalid_key";
    error = authErrorCode(usage?.body) === "api_key_expired"
      ? "La clave de OpenCode Go venció. Crea una nueva en OpenCode Console → API keys y vuelve a conectar el proveedor."
      : "La clave de OpenCode Go no es válida.";
  }
  else if (usage.status === 403) state = "no_subscription";
  else if (usage.status !== 200 || usage.body === undefined) state = "unavailable";
  else {
    try { meters = parseGoUsage(usage.body); }
    catch { state = "unavailable"; error = "La respuesta de uso no tiene el formato esperado."; }
  }

  let costs: GoModelCost[] = [];
  if (models?.status === 200 && models.body !== undefined) {
    try { costs = parseGoModels(models.body); }
    catch { /* The models endpoint is optional; keep the usage meters. */ }
  }
  if (state === "active" && !meters.length) state = "unavailable";
  if (state === "unavailable" && !error) error = "No se pudo consultar la suscripción Go.";
  if (state === "invalid_key" && !error) error = "La clave de OpenCode Go no es válida.";
  if (state === "no_subscription") error = "No hay una suscripción Go activa para esta clave.";

  return { state, checkedAt, usage: meters, models: costs, referenceExample: GO_REFERENCE_EXAMPLE, ...(error ? { error } : {}) };
}
