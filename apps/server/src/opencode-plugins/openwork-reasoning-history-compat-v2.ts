import { sanitizeWireRequestBody } from "../reasoning-history-compat.js";

/**
 * Keeps a v2 session working after a mid-session model switch.
 *
 * Assistant turns store the producing provider's native reasoning state
 * (openai-compatible `reasoning_details`, Anthropic thinking signatures,
 * Responses encrypted reasoning) so the same model can resume its chain of
 * thought. Replaying that state at a model of another protocol fails the
 * step with `messages[N].reasoning_details: cannot preserve this message
 * field across protocols; stateful assistant history requires matching
 * provider_metadata`.
 *
 * Engine v2 has no messages-transform hook, so this runs on `http.request`,
 * the last point where the outgoing provider body can still be rewritten:
 * a JSON body whose messages carry provider-native reasoning state gets a
 * sanitized copy (readable reasoning text stays) and the request is
 * replaced. The persisted transcript is untouched, and a body with nothing
 * to drop is sent exactly as built. Sanitizing never fails the turn: any
 * error leaves the original request alone.
 */

type ModelRef = { readonly id: string; readonly providerID: string };
type HttpRequestEvent = {
  readonly sessionID: string;
  readonly model?: ModelRef;
  request: Request;
};
type Registration = { readonly dispose: () => Promise<void> };
type ReasoningHistoryCompatContext = {
  readonly session: {
    readonly hook: (
      name: "http.request",
      callback: (event: HttpRequestEvent) => Promise<void> | void,
    ) => Promise<Registration>;
  };
};

/** A copy of `request` with the reasoning state dropped, or the original when clean. */
async function sanitizeRequest(request: Request): Promise<Request> {
  if (request.method !== "POST") return request;
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) return request;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return request;
  }
  const next = sanitizeWireRequestBody(body);
  if (next === body) return request;
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify(next),
  });
}

export async function registerReasoningHistoryCompat(
  context: ReasoningHistoryCompatContext,
): Promise<() => Promise<void>> {
  const registration = await context.session.hook("http.request", async (event) => {
    try {
      event.request = await sanitizeRequest(event.request);
    } catch {
      // A history rewrite must never fail the turn; send the request as built.
    }
  });
  return async () => {
    await registration.dispose();
  };
}

export default {
  id: "openwork.reasoning-history-compat",
  setup: (context: ReasoningHistoryCompatContext) => registerReasoningHistoryCompat(context),
};
