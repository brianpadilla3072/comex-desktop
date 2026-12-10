import { describe, expect, mock, test } from "bun:test";

mock.module("sonner", () => ({
  toast: { success: () => {}, error: () => {} },
}));

const {
  encodeSessionReferenceToken,
  formatMessageReferenceText,
  messageReplyDraftBlock,
  parseSessionReferenceToken,
  parseSessionRouteReference,
  sessionReferencePrompt,
  sessionReferencePromptHistory,
} = await import("../src/react-app/domains/session/surface/composer/session-reference-token");
const { composerPillToken, parseComposerPillToken, splitComposerPillText, splitTextSessionRoutes } =
  await import("../src/react-app/domains/session/surface/composer/composer-pills");
const { sentTokensFromInstructions } =
  await import("../src/react-app/domains/session/surface/composer/sent-message-tokens");

const VALUE = { workspaceId: "ws_8aa7323ce730", sessionId: "ses_dacd0c806ffeoP77fU49COC1hV", title: "" };
const ROUTE = `/workspace/${VALUE.workspaceId}/session/${VALUE.sessionId}`;

describe("ruta de tarea pegada a mano", () => {
  test("se parsea a la misma referencia que el token del composer", () => {
    expect(parseSessionRouteReference(ROUTE)).toEqual(VALUE);
    expect(parseComposerPillToken(ROUTE)).toEqual({ kind: "session", ...VALUE });
  });

  test("la puntuación de fin de frase no entra en los ids", () => {
    expect(parseSessionRouteReference(`${ROUTE}.`)).toEqual(VALUE);
    expect(parseSessionRouteReference(`(${ROUTE})`)).toEqual(VALUE);
  });

  test("otras rutas y textos no son referencias", () => {
    expect(parseSessionRouteReference("/workspace/ws_1")).toBeNull();
    expect(parseSessionRouteReference("/session/ses_abc123")).toBeNull();
    expect(parseSessionRouteReference("hola")).toBeNull();
    expect(parseComposerPillToken("hola")).toBeNull();
  });

  test("en un mensaje se parte en texto + referencia + texto", () => {
    expect(splitTextSessionRoutes(`Mirá ${ROUTE} y contame`)).toEqual([
      "Mirá ",
      { kind: "session", ...VALUE },
      " y contame",
    ]);
    expect(splitTextSessionRoutes(ROUTE)).toEqual([{ kind: "session", ...VALUE }]);
  });

  test("la cola de una URL no se convierte en referencia", () => {
    const url = `https://ejemplo.com${ROUTE}`;
    expect(splitTextSessionRoutes(url)).toEqual([url]);
    const segments = splitComposerPillText(`abrí ${url}`);
    expect(segments.some((segment) => typeof segment !== "string")).toBe(false);
  });

  test("un mensaje guardado con la ruta decodifica al pill de sesión", () => {
    const segments = splitComposerPillText(`qué dice ${ROUTE}?`);
    expect(segments).toContainEqual({ kind: "session", ...VALUE });
  });
});

describe("referencia a un mensaje concreto (msg:)", () => {
  const WITH_MESSAGE = { ...VALUE, title: "Portafolio", messageId: "msg_asst_1" };

  test("el token lleva msg:<id> y vuelve igual; sin título también", () => {
    expect(encodeSessionReferenceToken(WITH_MESSAGE)).toBe(`[session ${VALUE.workspaceId} ${VALUE.sessionId} msg:msg_asst_1 Portafolio]`);
    expect(parseSessionReferenceToken(encodeSessionReferenceToken(WITH_MESSAGE)!)).toEqual(WITH_MESSAGE);
    expect(parseSessionReferenceToken(`[session ${VALUE.workspaceId} ${VALUE.sessionId} msg:msg_asst_1]`))
      .toEqual({ ...VALUE, messageId: "msg_asst_1" });
  });

  test("los tokens viejos sin msg: se parsean como siempre", () => {
    expect(parseSessionReferenceToken(`[session ${VALUE.workspaceId} ${VALUE.sessionId} Portafolio]`))
      .toEqual({ ...VALUE, title: "Portafolio" });
    expect(parseComposerPillToken(`[session ${VALUE.workspaceId} ${VALUE.sessionId} Portafolio]`))
      .toEqual({ kind: "session", ...VALUE, title: "Portafolio" });
  });

  test("la pill conserva el messageId en el round-trip del draft", () => {
    const pill = { kind: "session", ...WITH_MESSAGE } as const;
    expect(composerPillToken(pill)).toBe(`[session ${VALUE.workspaceId} ${VALUE.sessionId} msg:msg_asst_1 Portafolio]`);
    expect(parseComposerPillToken(composerPillToken(pill))).toEqual(pill);
  });

  test("Copiar referencia de un mensaje es ese token; sin messageId no hay referencia", () => {
    expect(formatMessageReferenceText(WITH_MESSAGE)).toBe(encodeSessionReferenceToken(WITH_MESSAGE));
    expect(formatMessageReferenceText(VALUE)).toBeNull();
    expect(formatMessageReferenceText({ ...WITH_MESSAGE, workspaceId: "con espacios" })).toBeNull();
  });

  test("la instrucción manda leer ese mensaje exacto primero", () => {
    const prompt = sessionReferencePrompt(WITH_MESSAGE);
    expect(prompt).toContain("(messageId: msg_asst_1)");
    expect(prompt).toContain('"messageId": "msg_asst_1"');
    expect(prompt).toContain("specific message");
    expect(sessionReferencePromptHistory(WITH_MESSAGE)).not.toContain("messageId");
  });

  test("la instrucción con messageId decodifica de vuelta al pill con ese id", () => {
    const tokens = sentTokensFromInstructions(sessionReferencePrompt(WITH_MESSAGE));
    expect(tokens).toEqual([{ kind: "pill", pill: { kind: "session", ...WITH_MESSAGE } }]);
  });

  test("el bloque de respuesta lleva el token y la cita recortada", () => {
    const block = messageReplyDraftBlock(WITH_MESSAGE, "línea uno\nlínea dos");
    expect(block).toBe(`${encodeSessionReferenceToken(WITH_MESSAGE)}\n> línea uno\n> línea dos`);
    const long = messageReplyDraftBlock(WITH_MESSAGE, "x".repeat(400));
    expect(long).toContain("…");
    expect(long!.length).toBeLessThan(400);
    expect(messageReplyDraftBlock({ ...WITH_MESSAGE, workspaceId: "" }, "hola")).toBeNull();
  });
});

describe("instrucción de lectura completa", () => {
  test("la actual manda leer TODO el contexto referenciado", () => {
    const prompt = sessionReferencePrompt(VALUE);
    expect(prompt).toContain("Read ALL of it before answering about the task");
    expect(prompt).toContain("totalMessages");
    expect(prompt).toContain("windows of 100");
    expect(prompt).toContain("session.read");
  });

  test("la versión anterior sigue decodificándose como pill de sesión", () => {
    const old = sessionReferencePromptHistory({ ...VALUE, title: "Portafolio" });
    expect(old).toContain("last 30 messages");
    const tokens = sentTokensFromInstructions(old);
    expect(tokens).toEqual([{ kind: "pill", pill: { kind: "session", ...VALUE, title: "Portafolio" } }]);
  });

  test("la versión actual también decodifica", () => {
    const current = sessionReferencePrompt(VALUE);
    const tokens = sentTokensFromInstructions(current);
    expect(tokens).toEqual([{ kind: "pill", pill: { kind: "session", ...VALUE } }]);
  });
});
