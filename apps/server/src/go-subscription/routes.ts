/** `GET /go-subscription` on the local server.
 *
 * Read-only and opt-in: nothing is fetched until the UI asks for it. The Go key
 * is read from OpenCode's own auth.json on this computer; it is never returned,
 * logged, or accepted from the request body. A short in-process cache avoids
 * hammering the upstream when the picker re-renders or the model changes. */

import { readLocalProviderApiKeys } from "../opencode-v2-local-auth.js";
import { addRoute, type Route } from "../routes/registry.js";
import { fetchGoSnapshot } from "./client.js";
import { GO_REFERENCE_EXAMPLE, type GoState, type GoSubscriptionSnapshot } from "./core.js";

const CACHE_TTL_MS = 60_000;

export interface GoSubscriptionRouteOptions {
  routes: Route[];
  jsonResponse: (body: unknown, status?: number) => Response;
  /** Injectable for tests; never reads a key from the request. */
  readKey?: () => Promise<Map<string, string>>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function emptySnapshot(state: GoState, checkedAt: string, error?: string): GoSubscriptionSnapshot {
  return { state, checkedAt, usage: [], models: [], referenceExample: GO_REFERENCE_EXAMPLE, ...(error ? { error } : {}) };
}

export function registerGoSubscriptionRoutes(options: GoSubscriptionRouteOptions): void {
  const { routes, jsonResponse } = options;
  const readKey = options.readKey ?? readLocalProviderApiKeys;
  const now = options.now ?? Date.now;
  let cache: { value: GoSubscriptionSnapshot; at: number } | undefined;
  const store = (value: GoSubscriptionSnapshot) => { cache = { value, at: now() }; return jsonResponse(value); };

  addRoute(routes, "GET", "/go-subscription", "client", async ctx => {
    const refresh = ctx.url.searchParams.get("refresh") === "1";
    if (!refresh && cache && now() - cache.at < CACHE_TTL_MS) return jsonResponse(cache.value);

    let apiKey: string | undefined;
    try {
      const keys = await readKey();
      apiKey = keys.get("opencode-go") ?? keys.get("opencode");
    } catch { /* An unreadable local store is reported as "no key", never as a crash. */ }
    const checkedAt = new Date(now()).toISOString();
    if (!apiKey) return store(emptySnapshot("no_key", checkedAt, "No hay una clave de OpenCode Go conectada en este equipo."));

    try {
      return store(await fetchGoSnapshot({ apiKey, fetchImpl: options.fetchImpl, now }));
    } catch {
      return store(emptySnapshot("unavailable", checkedAt, "No se pudo consultar la suscripción Go."));
    }
  });
}
