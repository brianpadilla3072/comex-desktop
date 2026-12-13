import assert from "node:assert/strict";
import { test } from "node:test";

import plugin from "../src/opencode-plugins/openwork-reasoning-history-compat-v2.js";

type HookCallback = (event: { sessionID: string; request: Request }) => Promise<void> | void;

function fakeContext() {
  let callback: HookCallback | undefined;
  let disposed = false;
  const context = {
    session: {
      hook: async (name: "http.request", handler: HookCallback) => {
        assert.equal(name, "http.request");
        callback = handler;
        return {
          dispose: async () => {
            disposed = true;
          },
        };
      },
    },
  };
  return {
    context,
    run: async (request: Request) => {
      assert.ok(callback, "the plugin registered its http.request hook");
      const event = { sessionID: "ses_test", request };
      await callback(event);
      return event.request;
    },
    disposed: () => disposed,
  };
}

function chatRequest(body: unknown, contentType = "application/json") {
  return new Request("https://gateway.example/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": contentType, "x-keep": "1" },
    body: JSON.stringify(body),
  });
}

test("v2 plugin strips reasoning_details from the outgoing body", async () => {
  const fake = fakeContext();
  const dispose = await plugin.setup(fake.context);
  const request = chatRequest({
    model: "mimo-v2.6-flash-free",
    messages: [
      { role: "assistant", content: "listo", reasoning_content: "pensando", reasoning_details: [{ type: "reasoning.text", text: "pensando" }] },
    ],
  });
  const sent = await fake.run(request);
  assert.notEqual(sent, request);
  assert.equal(sent.headers.get("x-keep"), "1");
  assert.equal(sent.headers.get("content-length"), null);
  const body = await sent.json() as { messages: Array<Record<string, unknown>> };
  assert.equal("reasoning_details" in body.messages[0], false);
  assert.equal(body.messages[0].reasoning_content, "pensando");
  await dispose();
  assert.equal(fake.disposed(), true);
});

test("v2 plugin leaves clean, non-JSON and non-POST requests exactly as built", async () => {
  const fake = fakeContext();
  await plugin.setup(fake.context);

  const clean = chatRequest({ messages: [{ role: "assistant", content: "listo", reasoning_content: "pensando" }] });
  assert.equal(await fake.run(clean), clean);

  const plain = new Request("https://gateway.example/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "reasoning_details",
  });
  assert.equal(await fake.run(plain), plain);

  const get = new Request("https://gateway.example/v1/models", { method: "GET" });
  assert.equal(await fake.run(get), get);
});
