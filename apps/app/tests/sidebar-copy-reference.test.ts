import { describe, expect, mock, test } from "bun:test";

const toasts: { kind: string; message: string }[] = [];
mock.module("sonner", () => ({
  toast: {
    success: (message: string) => { toasts.push({ kind: "success", message }); },
    error: (message: string) => { toasts.push({ kind: "error", message }); },
  },
}));

const {
  copyReferenceAction,
  formatSessionCopyReference,
  formatWorkspaceCopyReference,
  writeReferenceToClipboard,
} = await import("../src/react-app/domains/session/sidebar/copy-reference");
const { parseSessionReferenceToken, sessionReferencePrompt } =
  await import("../src/react-app/domains/session/surface/composer/session-reference-token");
const { splitComposerPillText } =
  await import("../src/react-app/domains/session/surface/composer/composer-pills");
const { dispatchMenuAction, serializeMenuActions } =
  await import("../src/components/ui/action-menu-model");

const SESSION = { workspaceId: "ws_1", sessionId: "ses_abc123", title: "Fix login bug" };

async function withClipboard(
  value: { writeText: (text: string) => Promise<void> } | undefined,
  run: () => Promise<void>,
): Promise<void> {
  const original = navigator.clipboard;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
  try {
    await run();
  } finally {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: original });
  }
}

describe("referencia de sesión", () => {
  test("se copia como token [session …] y vuelve a parsearse igual", () => {
    const text = formatSessionCopyReference(SESSION);
    expect(text).toBe("[session ws_1 ses_abc123 Fix login bug]");
    expect(parseSessionReferenceToken(text!)).toEqual(SESSION);
  });

  test("pegada en un chat nuevo se reconoce como referencia a esa tarea", () => {
    const text = formatSessionCopyReference(SESSION)!;
    const segments = splitComposerPillText(`Mirá ${text} y contame qué falta`);
    const pill = segments.find(segment => typeof segment !== "string" && segment.kind === "session");
    expect(pill).toEqual({ kind: "session", ...SESSION });
    const prompt = sessionReferencePrompt(SESSION);
    expect(prompt).toContain('"sessionId": "ses_abc123"');
    expect(prompt).toContain("session.read");
  });

  test("un título con corchetes o saltos de línea no rompe el token", () => {
    const text = formatSessionCopyReference({ ...SESSION, title: "Fix [login]\nbug" });
    const parsed = parseSessionReferenceToken(text!);
    expect(parsed?.sessionId).toBe(SESSION.sessionId);
    expect(parsed?.title).not.toContain("[");
    expect(parsed?.title).not.toContain("\n");
  });

  test("ids que no sobreviven como segmentos caen a una línea descriptiva con ambos ids", () => {
    const text = formatSessionCopyReference({ workspaceId: "ws con espacios", sessionId: "ses_abc123", title: "Fix" });
    expect(text).toBe("Task «Fix» (workspaceId: ws con espacios, sessionId: ses_abc123)");
  });

  test("sin ids no hay referencia", () => {
    expect(formatSessionCopyReference({ workspaceId: "", sessionId: "ses_abc123" })).toBeNull();
    expect(formatSessionCopyReference({ workspaceId: "ws_1", sessionId: "  " })).toBeNull();
  });
});

describe("referencia de workspace", () => {
  test("lleva nombre, workspaceId y ruta", () => {
    const text = formatWorkspaceCopyReference({
      workspaceId: "ws_9",
      label: "Comex Desktop",
      path: "/home/brian/comex-desktop",
    });
    expect(text).toBe("Workspace «Comex Desktop» · workspaceId: ws_9 · ruta: /home/brian/comex-desktop");
  });

  test("sin ruta no inventa ninguna, y limpia el nombre", () => {
    const text = formatWorkspaceCopyReference({ workspaceId: "ws_9", label: "Mi [proyecto]\n" });
    expect(text).toBe("Workspace «Mi proyecto» · workspaceId: ws_9");
  });
});

describe("copiar al portapapeles", () => {
  test("la acción escribe la referencia y avisa el éxito", async () => {
    toasts.length = 0;
    let copied = "";
    await withClipboard({ writeText: async (text) => { copied = text; } }, async () => {
      const text = formatSessionCopyReference(SESSION)!;
      const actions = [copyReferenceAction(text)];
      expect(serializeMenuActions(actions)[0]).toMatchObject({ type: "item", id: "copy-reference" });
      expect(await dispatchMenuAction(actions, "copy-reference")).toBe(true);
      expect(copied).toBe(text);
    });
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.kind).toBe("success");
  });

  test("sin portapapeles disponible avisa el error sin lanzar", async () => {
    toasts.length = 0;
    await withClipboard(undefined, async () => {
      expect(await writeReferenceToClipboard("[session ws_1 ses_abc123 X]")).toBe(false);
      expect(await dispatchMenuAction([copyReferenceAction("texto")], "copy-reference")).toBe(true);
    });
    expect(toasts.map(toast => toast.kind)).toEqual(["error"]);
  });
});
