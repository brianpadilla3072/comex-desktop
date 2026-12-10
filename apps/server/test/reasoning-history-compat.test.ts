import assert from "node:assert/strict";
import { test } from "node:test";
import {
  messageModel,
  sameModel,
  sanitizeReasoningPart,
  sanitizeStepMessages,
  sanitizeWireRequestBody,
  stepModel,
} from "../src/reasoning-history-compat.js";

const KIMI = { providerID: "opencode-go", modelID: "kimi-k3" };
const MIMO = { providerID: "opencode-go", modelID: "mimo-v2.6-flash-free" };

function userMessage(model: { providerID: string; modelID: string }) {
  return { info: { role: "user", model }, parts: [{ type: "text", text: "hola" }] };
}

function assistantMessage(options: {
  model?: { providerID: string; modelID: string } | { providerID: string; id: string };
  text?: string;
  state?: Record<string, unknown>;
  native?: Record<string, unknown>;
  wire?: Record<string, unknown>;
}) {
  const info: Record<string, unknown> = {
    role: "assistant",
    ...(options.model && "modelID" in options.model
      ? { providerID: options.model.providerID, modelID: options.model.modelID }
      : { model: options.model }),
  };
  const part: Record<string, unknown> = { type: "reasoning", text: options.text ?? "pensando" };
  if (options.state) part.state = options.state;
  if (options.native) part.native = options.native;
  return { info, parts: [part, { type: "text", text: "listo" }], ...(options.wire ?? {}) };
}

test("reads the step model from the newest user message", () => {
  const messages = [userMessage(KIMI), assistantMessage({ model: KIMI }), userMessage(MIMO)];
  assert.deepEqual(stepModel(messages), MIMO);
  assert.deepEqual(messageModel(messages[1]), KIMI);
  assert.equal(sameModel(KIMI, { ...KIMI }), true);
  assert.equal(sameModel(KIMI, MIMO), false);
});

test("reads v2 assistant model ids from the message model record", () => {
  const message = assistantMessage({ model: { providerID: "opencode-go", id: "kimi-k3" } });
  assert.deepEqual(messageModel(message), { providerID: "opencode-go", modelID: "kimi-k3" });
});

test("drops native reasoning state from turns made by another model", () => {
  const messages: unknown[] = [
    assistantMessage({
      model: KIMI,
      state: { reasoningField: "reasoning_content", reasoningDetails: [{ type: "reasoning.text", text: "pensando" }] },
      native: { signature: "sig-1" },
    }),
    userMessage(MIMO),
  ];
  sanitizeStepMessages(messages);
  const part = (messages[0] as { parts: Array<Record<string, unknown>> }).parts[0];
  assert.equal(part.text, "pensando", "the readable reasoning stays");
  assert.deepEqual(part.state, undefined);
  assert.deepEqual(part.native, undefined);
});

test("keeps native reasoning state on turns made by the model being called", () => {
  const state = { reasoningField: "reasoning_content", reasoningDetails: [{ type: "reasoning.text" }] };
  const messages: unknown[] = [assistantMessage({ model: MIMO, state, native: { signature: "sig-1" } }), userMessage(MIMO)];
  sanitizeStepMessages(messages);
  const part = (messages[0] as { parts: Array<Record<string, unknown>> }).parts[0];
  assert.deepEqual(part.state, state);
  assert.deepEqual(part.native, { signature: "sig-1" });
});

test("drops wire-level reasoning fields and provider metadata from foreign turns", () => {
  const messages: unknown[] = [
    {
      info: { role: "assistant", providerID: "opencode-go", modelID: "kimi-k3" },
      parts: [{ type: "reasoning", text: "x", providerMetadata: { "opencode-go": { reasoningDetails: [{ type: "reasoning.text" }], keep: 1 } } }],
      reasoning_details: [{ type: "reasoning.text" }],
      reasoning_content: "x",
    },
    userMessage(MIMO),
  ];
  sanitizeStepMessages(messages);
  const out = messages[0] as Record<string, unknown>;
  assert.equal("reasoning_details" in out, false);
  assert.equal("reasoning_content" in out, false);
  assert.deepEqual((out.parts as Array<Record<string, unknown>>)[0].providerMetadata, { "opencode-go": { keep: 1 } });
});

test("leaves flat user and tool messages alone and never mutates the originals", () => {
  const tool = { role: "tool", content: [{ type: "tool", state: { status: "completed" } }] };
  const original = assistantMessage({
    model: KIMI,
    state: { reasoningDetails: [{ type: "reasoning.text" }] },
    native: { signature: "sig-1" },
  });
  const snapshot = JSON.stringify(original);
  const messages: unknown[] = [original, tool, userMessage(MIMO)];
  sanitizeStepMessages(messages);
  assert.equal(JSON.stringify(original), snapshot, "the transcript record is not rewritten");
  assert.equal(messages[1], tool);
});

test("treats a turn with no model info as foreign and still sanitizes it", () => {
  const messages: unknown[] = [
    { info: { role: "assistant" }, parts: [{ type: "reasoning", text: "x", state: { reasoningDetails: [{ type: "reasoning.text" }] } }] },
    userMessage(MIMO),
  ];
  sanitizeStepMessages(messages);
  assert.deepEqual((messages[0] as { parts: Array<Record<string, unknown>> }).parts[0].state, undefined);
});

test("wire sanitizer drops reasoning_details but keeps readable reasoning text", () => {
  const body = {
    model: "mimo-v2.6-flash-free",
    messages: [
      { role: "user", content: "hola" },
      {
        role: "assistant",
        content: "listo",
        reasoning_content: "pensando",
        reasoning_details: [{ type: "reasoning.text", text: "pensando", format: "openai-responses-v1" }],
      },
      { role: "user", content: "seguí" },
    ],
  };
  const next = sanitizeWireRequestBody(body) as typeof body;
  assert.notEqual(next, body);
  const assistant = next.messages[1] as Record<string, unknown>;
  assert.equal("reasoning_details" in assistant, false);
  assert.equal(assistant.reasoning_content, "pensando");
  assert.equal(assistant.content, "listo");
  assert.equal("reasoning_details" in (body.messages[1] as Record<string, unknown>), true, "the built body is not mutated");
});

test("wire sanitizer drops thinking blocks and encrypted reasoning items", () => {
  const body = {
    messages: [{
      role: "assistant",
      content: [
        { type: "thinking", thinking: "pensando", signature: "sig-1" },
        { type: "text", text: "listo" },
      ],
    }],
    input: [
      { type: "reasoning", encrypted_content: "gAAAA", summary: [{ type: "summary_text", text: "resumen" }] },
      { role: "assistant", content: [{ type: "output_text", text: "listo" }] },
    ],
  };
  const next = sanitizeWireRequestBody(body) as {
    messages: Array<{ content: unknown[] }>;
    input: Array<Record<string, unknown>>;
  };
  assert.deepEqual(next.messages[0].content, [{ type: "text", text: "listo" }]);
  assert.deepEqual(next.input[0], { type: "reasoning", summary: [{ type: "summary_text", text: "resumen" }] });
  assert.deepEqual(next.input[1], { role: "assistant", content: [{ type: "output_text", text: "listo" }] });
});

test("wire sanitizer leaves clean bodies and foreign shapes untouched", () => {
  const clean = { messages: [{ role: "user", content: "hola" }, { role: "assistant", content: "listo", reasoning_content: "pensando" }] };
  assert.equal(sanitizeWireRequestBody(clean), clean);
  assert.equal(sanitizeWireRequestBody("texto"), "texto");
  assert.equal(sanitizeWireRequestBody(null), null);
  const empty: Record<string, unknown> = {};
  assert.equal(sanitizeWireRequestBody(empty), empty);
});

test("sanitizeReasoningPart keeps unrelated native and state keys", () => {
  const part = {
    type: "reasoning",
    text: "x",
    state: { reasoningField: "reasoning_content", other: 1 },
    native: { signature: "s", itemId: "i1", phase: "start" },
  };
  const out = sanitizeReasoningPart(part) as Record<string, unknown>;
  assert.deepEqual(out.state, { other: 1 });
  assert.deepEqual(out.native, { itemId: "i1", phase: "start" });
  assert.equal(part.state.reasoningField, "reasoning_content", "input is not mutated");
});
