/**
 * Cross-protocol reasoning history compatibility.
 *
 * Assistant turns keep the provider's native reasoning state (openai-chat
 * `reasoning_details` / `reasoningField`, Anthropic thinking `signature`) so
 * the same model can resume its chain of thought. Replaying that state at a
 * model of another protocol is what fails with
 * `messages[N].reasoning_details: cannot preserve this message field across
 * protocols; stateful assistant history requires matching provider_metadata`
 * and blocks the step after a mid-session model switch.
 *
 * These helpers drop only that provider-native state from the copy sent to the
 * new model. The readable reasoning text stays, so the transcript is unchanged
 * and switching back to the original model restores its own state.
 */

type JsonRecord = Record<string, unknown>;

export type StepModelRef = { providerID: string; modelID: string };

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function messageInfo(message: unknown): JsonRecord | null {
  if (!isRecord(message)) return null;
  return isRecord(message.info) ? message.info : message;
}

function messageParts(message: unknown): unknown[] {
  if (!isRecord(message)) return [];
  if (Array.isArray(message.parts)) return message.parts;
  if (Array.isArray(message.content)) return message.content;
  return [];
}

/** Model of one message, from the shapes the engine uses in `info` and roots. */
export function messageModel(message: unknown): StepModelRef | null {
  const info = messageInfo(message);
  if (!info) return null;
  const model = isRecord(info.model) ? info.model : null;
  const providerID = optionalString(model?.providerID) ?? optionalString(info.providerID);
  const modelID = optionalString(model?.modelID) ?? optionalString(model?.id) ?? optionalString(info.modelID);
  return providerID && modelID ? { providerID, modelID } : null;
}

/** The model this step is about to call: the newest user message carries it. */
export function stepModel(messages: readonly unknown[]): StepModelRef | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const info = messageInfo(messages[index]);
    if (!info || info.role !== "user") continue;
    return messageModel(messages[index]);
  }
  return null;
}

export function sameModel(a: StepModelRef | null, b: StepModelRef | null): boolean {
  return a !== null && b !== null && a.providerID === b.providerID && a.modelID === b.modelID;
}

/** `state` keys that carry the provider's reasoning chain across turns. */
const REASONING_STATE_KEYS = ["reasoningDetails", "reasoningField"] as const;
/** Wire-level assistant fields populated from that state. */
const REASONING_MESSAGE_FIELDS = ["reasoning_details", "reasoning_content", "reasoning_text"] as const;
/** `providerMetadata[provider]` keys that replay native reasoning. */
const REASONING_METADATA_KEYS = ["reasoningDetails", "reasoningField", "signature"] as const;
/** `native` keys that hold thinking signatures or the native reasoning field. */
const REASONING_NATIVE_KEYS = ["reasoningDetails", "reasoningField", "signature"] as const;

function deleteKeys(source: JsonRecord, keys: readonly string[]): JsonRecord | null {
  let cleaned: JsonRecord | null = null;
  for (const key of keys) {
    if (!(key in source)) continue;
    cleaned ??= { ...source };
    delete cleaned[key];
  }
  return cleaned;
}

function sanitizeProviderMetadata(value: unknown): unknown {
  if (!isRecord(value)) return value;
  let cleaned: JsonRecord | null = null;
  for (const [provider, meta] of Object.entries(value)) {
    if (!isRecord(meta)) continue;
    const next = deleteKeys(meta, REASONING_METADATA_KEYS);
    if (!next) continue;
    cleaned ??= { ...value };
    cleaned[provider] = next;
  }
  return cleaned ?? value;
}

/** Drops provider-native reasoning state from one part; keeps its text. */
export function sanitizeReasoningPart(part: unknown): unknown {
  if (!isRecord(part)) return part;
  let cleaned: JsonRecord | null = null;
  const set = (key: string, value: unknown) => {
    cleaned ??= { ...part };
    cleaned[key] = value;
  };

  if (isRecord(part.state)) {
    const state = deleteKeys(part.state, REASONING_STATE_KEYS);
    if (state) {
      if (Object.keys(state).length === 0) {
        cleaned ??= { ...part };
        delete cleaned.state;
      } else {
        set("state", state);
      }
    }
  }
  // `native` only appears on reasoning parts and is entirely provider-native
  // (signature, native field name). Anything else in it is not reasoning.
  if (part.type === "reasoning" && isRecord(part.native)) {
    const native = deleteKeys(part.native, REASONING_NATIVE_KEYS);
    const residue = native ?? part.native;
    if (native && Object.keys(residue).length === 0) {
      cleaned ??= { ...part };
      delete cleaned.native;
    } else if (native) {
      set("native", native);
    }
  }
  if (isRecord(part.providerMetadata)) {
    const meta = sanitizeProviderMetadata(part.providerMetadata);
    if (meta !== part.providerMetadata) set("providerMetadata", meta);
  }
  const wire = deleteKeys(cleaned ?? part, REASONING_MESSAGE_FIELDS);
  return wire ?? cleaned ?? part;
}

/** Drops wire-level reasoning fields from a message root or `info` record. */
function sanitizeInfo(info: JsonRecord): JsonRecord {
  let cleaned = info;
  const wire = deleteKeys(cleaned, REASONING_MESSAGE_FIELDS);
  if (wire) cleaned = wire;
  if (isRecord(cleaned.providerMetadata)) {
    const meta = sanitizeProviderMetadata(cleaned.providerMetadata);
    if (meta !== cleaned.providerMetadata) {
      cleaned = { ...cleaned };
      cleaned.providerMetadata = meta;
    }
  }
  return cleaned;
}

function withParts(message: JsonRecord, parts: unknown[]): JsonRecord {
  const out = { ...message };
  if (Array.isArray(message.parts)) out.parts = parts;
  if (Array.isArray(message.content)) out.content = parts;
  return out;
}

/** Rewrites one message when it was produced by another model. */
function sanitizeMessage(message: unknown, current: StepModelRef | null): unknown {
  const info = messageInfo(message);
  if (!info || info.role !== "assistant") return message;
  if (sameModel(messageModel(message), current)) return message;
  if (!isRecord(message)) return message;

  const parts = messageParts(message);
  const sanitizedParts = parts.map(sanitizeReasoningPart);
  const partsChanged = sanitizedParts.some((part, index) => part !== parts[index]);

  if (isRecord(message.info)) {
    const infoNext = sanitizeInfo(message.info);
    const rootNext = deleteKeys(message, REASONING_MESSAGE_FIELDS);
    if (infoNext === message.info && rootNext === null && !partsChanged) return message;
    const out = partsChanged ? withParts(message, sanitizedParts) : { ...message };
    if (infoNext !== message.info) out.info = infoNext;
    if (rootNext) {
      for (const key of REASONING_MESSAGE_FIELDS) delete out[key];
    }
    return out;
  }

  const infoNext = sanitizeInfo(message);
  if (infoNext === message && !partsChanged) return message;
  const base = infoNext === message ? { ...message } : infoNext;
  return withParts(base, partsChanged ? sanitizedParts : parts);
}

/**
 * Sanitizes the provider-facing copy of a step's messages in place (the hook's
 * `output.messages` array). The persisted transcript is untouched, so a later
 * step back on the original model still sees its own reasoning state.
 */
export function sanitizeStepMessages(messages: unknown[]): void {
  const current = stepModel(messages);
  for (let index = 0; index < messages.length; index += 1) {
    const next = sanitizeMessage(messages[index], current);
    if (next !== messages[index]) messages[index] = next;
  }
}

// ---------------------------------------------------------------------------
// Wire level (engine v2)
//
// v2 has no messages-transform hook: the last place OpenWork can rewrite what
// is sent is the outgoing HTTP request body. By then each turn is already
// wire-shaped (`reasoning_details`, thinking blocks, encrypted reasoning
// items) and no longer says which model produced it, so the only rule that
// holds for every model switch is to drop provider-native reasoning state
// everywhere and keep the readable reasoning text fields. Returns the
// original body untouched when there is nothing to drop.
// ---------------------------------------------------------------------------

/** Content block types whose signature/state only another model could have made. */
const WIRE_REASONING_BLOCK_TYPES = new Set(["thinking", "redacted_thinking"]);

function sanitizeWireBlock(block: unknown): unknown {
  if (!isRecord(block)) return block;
  if (block.type === "reasoning") {
    // Responses-style reasoning items carry encrypted state across turns.
    return deleteKeys(block, ["encrypted_content", "reasoning_details"]) ?? block;
  }
  if ("reasoning_details" in block) {
    return deleteKeys(block, ["reasoning_details"]) ?? block;
  }
  return block;
}

function sanitizeWireContent(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  let cleaned: unknown[] | null = null;
  for (let index = 0; index < content.length; index += 1) {
    const block = content[index];
    if (isRecord(block) && typeof block.type === "string" && WIRE_REASONING_BLOCK_TYPES.has(block.type)) {
      cleaned ??= content.slice(0, index);
      continue;
    }
    const next = sanitizeWireBlock(block);
    if (cleaned) cleaned.push(next);
    else if (next !== block) cleaned = [...content.slice(0, index), next];
  }
  return cleaned ?? content;
}

function sanitizeWireMessage(message: unknown): unknown {
  if (!isRecord(message)) return message;
  // Responses `input` items: reasoning items carry encrypted state.
  if (message.type === "reasoning") {
    return deleteKeys(message, ["encrypted_content", "reasoning_details"]) ?? message;
  }
  if (message.role !== "assistant" && typeof message.role === "string") return message;
  // Only the opaque details go: the readable reasoning fields stay.
  let cleaned = deleteKeys(message, ["reasoning_details"]) ?? message;
  if ("content" in cleaned) {
    const content = sanitizeWireContent(cleaned.content);
    if (content !== cleaned.content) cleaned = { ...cleaned, content };
  }
  return cleaned;
}

function sanitizeWireMessageList(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  let cleaned: unknown[] | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const next = sanitizeWireMessage(value[index]);
    if (next !== value[index]) {
      cleaned ??= [...value];
      cleaned[index] = next;
    }
  }
  return cleaned ?? value;
}

/**
 * Drops provider-native reasoning state from a serialized provider request
 * body (`messages` for chat/messages APIs, `input` for Responses). The
 * readable reasoning fields (`reasoning_content` and friends) stay. Returns
 * the body unchanged when it carries no such state.
 */
export function sanitizeWireRequestBody(body: unknown): unknown {
  if (!isRecord(body)) return body;
  let cleaned: JsonRecord | null = null;
  for (const key of ["messages", "input"] as const) {
    if (!(key in body)) continue;
    const next = sanitizeWireMessageList(body[key]);
    if (next !== body[key]) {
      cleaned ??= { ...body };
      cleaned[key] = next;
    }
  }
  return cleaned ?? body;
}
