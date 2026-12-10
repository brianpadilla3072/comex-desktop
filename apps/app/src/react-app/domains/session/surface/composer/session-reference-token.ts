import { parseSessionReference, sessionReferenceHref } from "@/components/chat/session-reference";

/**
 * A `[session <workspaceId> <sessionId> <title>]` composer draft token is a
 * reference to another task, picked from the composer `#` menu. The ids keep
 * it stable when the task is renamed; the title is only the label shown when
 * the task can no longer be found.
 *
 * Sent, it becomes the task's route (`/workspace/<id>/session/<id>`), which
 * the transcript already renders as a link with the task's current title, plus
 * a synthetic instruction that tells the agent how to read it.
 */
export type SessionReferenceTokenValue = {
  workspaceId: string;
  sessionId: string;
  title: string;
  /** One specific message inside the task, when the reference points at it (`msg:<id>` in the token). */
  messageId?: string;
};

const SESSION_TOKEN_RE = /^\[session (\S+) (\S+)(?: ([^\]\n]*))?\]$/;

export function sanitizeSessionReferenceTitle(title: string) {
  return title.replace(/[[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Both ids must survive as route segments; anything else is not a reference. */
function validIdentity(workspaceId: string, sessionId: string) {
  const parsed = parseSessionReference(sessionReferenceHref({ workspaceId, sessionId }));
  return parsed?.workspaceId === workspaceId && parsed.sessionId === sessionId;
}

/** A message id that can live inside a token segment, or undefined. */
export function sanitizeSessionReferenceMessageId(messageId: string | undefined): string | undefined {
  const cleaned = (messageId ?? "").replace(/[\s[\]]+/g, "").trim();
  return cleaned || undefined;
}

export function encodeSessionReferenceToken(value: SessionReferenceTokenValue): string | null {
  if (!validIdentity(value.workspaceId, value.sessionId)) return null;
  const title = sanitizeSessionReferenceTitle(value.title);
  const messageId = sanitizeSessionReferenceMessageId(value.messageId);
  const segments = [value.workspaceId, value.sessionId, ...(messageId ? [`msg:${messageId}`] : []), ...(title ? [title] : [])];
  return `[session ${segments.join(" ")}]`;
}

/** The reference carried by one `[session …]` segment, or null. */
export function parseSessionReferenceToken(segment: string): SessionReferenceTokenValue | null {
  const match = segment.match(SESSION_TOKEN_RE);
  const workspaceId = match?.[1];
  const sessionId = match?.[2];
  if (!workspaceId || !sessionId || !validIdentity(workspaceId, sessionId)) return null;
  const rest = match[3] ?? "";
  // `msg:<messageId>` right after the session id points at one message; the
  // remainder is the title. Older tokens have no such segment.
  const messageMatch = /^msg:([^\s[\]]+)(?: (.*))?$/.exec(rest);
  const messageId = messageMatch ? sanitizeSessionReferenceMessageId(messageMatch[1]) : undefined;
  const title = sanitizeSessionReferenceTitle(messageMatch ? (messageMatch[2] ?? "") : rest);
  return { workspaceId, sessionId, title, ...(messageId ? { messageId } : {}) };
}

/**
 * A bare task route typed or pasted by hand (`/workspace/<id>/session/<id>`).
 * Sentence punctuation stuck to the end is not part of the ids.
 */
export function parseSessionRouteReference(segment: string): SessionReferenceTokenValue | null {
  const cleaned = segment.trim().replace(/^[\s([{'"`]+/g, "").replace(/[.,;:!?)\]}"']+$/g, "");
  const parsed = parseSessionReference(cleaned);
  if (!parsed?.workspaceId || !parsed.sessionId) return null;
  if (!validIdentity(parsed.workspaceId, parsed.sessionId)) return null;
  return { workspaceId: parsed.workspaceId, sessionId: parsed.sessionId, title: "" };
}

/** What the user message holds: the task route, rendered as a link in the transcript. */
export function sessionReferenceText(value: SessionReferenceTokenValue) {
  return sessionReferenceHref(value);
}

/** Model-facing steering text. Only ever sent as a synthetic part. */
export function sessionReferencePrompt(value: SessionReferenceTokenValue) {
  const title = value.title ? ` "${value.title}"` : "";
  const messageId = sanitizeSessionReferenceMessageId(value.messageId);
  const messageSteering = messageId
    ? ` The reference points to one specific message in that task (messageId: ${messageId}): read that exact message first with session.read args { "sessionId": "${value.sessionId}", "messageId": "${messageId}" }, then read the surrounding task as the request requires.`
    : "";
  return `The user referenced another OpenWork task${title} (sessionId: ${value.sessionId}, workspaceId: ${value.workspaceId}), shown in their message as ${sessionReferenceText(value)}. When it helps with the request, read it as context with the OpenWork session.read query (openwork_query id "session.read", args { "sessionId": "${value.sessionId}" }).${messageSteering} Read ALL of it before answering about the task: first query with "summary": true to learn totalMessages, then read the whole transcript in windows of 100 (from "start", then from "end"; use session.search for any passage in between) until the windows cover the total. A plain read returns only the last 30 messages and a summary only the first request and the last reply, so do not rely on either alone, and do not say something is missing from the task until you have covered it. If it cannot be read because it was deleted or is not accessible, say so briefly and continue without it. Do not change or send messages to that task unless the user asks.`;
}

/**
 * The one-line text "Copiar referencia" puts on the clipboard for one
 * message: the session token carrying `msg:<messageId>`, so pasting it into
 * any chat references that exact message. Null when the ids are not
 * referenceable.
 */
export function formatMessageReferenceText(value: SessionReferenceTokenValue): string | null {
  if (!sanitizeSessionReferenceMessageId(value.messageId)) return null;
  return encodeSessionReferenceToken(value);
}

/** How much of the referenced message a reply quote carries. */
const MESSAGE_REPLY_QUOTE_LIMIT = 280;

/**
 * Draft text a per-message Reply action inserts: the reference token (which
 * sends as the session pill pointing at that message) plus the message
 * quoted below it, so the reply reads as answering that passage. Null when
 * the reference cannot be encoded.
 */
export function messageReplyDraftBlock(value: SessionReferenceTokenValue, excerpt: string): string | null {
  const token = encodeSessionReferenceToken(value);
  if (!token) return null;
  const clean = excerpt.replace(/\s+$/g, "");
  if (!clean.trim()) return token;
  const clipped = clean.length > MESSAGE_REPLY_QUOTE_LIMIT
    ? `${clean.slice(0, MESSAGE_REPLY_QUOTE_LIMIT - 1).trimEnd()}…`
    : clean;
  const quote = clipped.split("\n").map((line) => `> ${line}`).join("\n");
  return `${token}\n${quote}`;
}

/**
 * The steering text sent before the "read ALL of it" strengthening. Kept so
 * instructions stored inline in older turns still decode back into the pill
 * (see sent-message-tokens); never sent for new turns.
 */
export function sessionReferencePromptHistory(value: SessionReferenceTokenValue) {
  const title = value.title ? ` "${value.title}"` : "";
  return `The user referenced another OpenWork task${title} (sessionId: ${value.sessionId}, workspaceId: ${value.workspaceId}), shown in their message as ${sessionReferenceText(value)}. When it helps with the request, read it as context with the OpenWork session.read query (openwork_query id "session.read", args { "sessionId": "${value.sessionId}" }; add "summary": true for a quick overview). A summary holds only the first request and the last reply, and a plain read only the last 30 messages: for details from earlier in the task, read again with "count" (up to 100) and "from": "start", or find the passage first with session.search, and do not say something is missing from the task until you have read that far back. If it cannot be read because it was deleted or is not accessible, say so briefly and continue without it. Do not change or send messages to that task unless the user asks.`;
}
