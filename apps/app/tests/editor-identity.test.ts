import { describe, expect, test } from "bun:test";
import {
  EDITOR_NAME, buildTabReference, editorInstanceId, editorInstanceName,
  formatTabReference, parseTabReference, referenceMenuLabel,
} from "../src/react-app/domains/artifacts/editor/identity";

describe("identidad del editor y referencias", () => {
  test("el editor tiene nombre y cada instancia el suyo", () => {
    expect(EDITOR_NAME).toBe("Estudio de libros");
    const a = editorInstanceName("Ingeniería de IA", "file:proyecto/libros/a.md");
    const b = editorInstanceName("Ingeniería de IA", "file:proyecto/libros/b.md");
    expect(a).toContain(EDITOR_NAME);
    expect(a).not.toBe(b);
    expect(editorInstanceId("tab-1")).toBe(editorInstanceId("tab-1"));
    expect(editorInstanceId("tab-1")).not.toBe(editorInstanceId("tab-2"));
  });

  test("la referencia es autocontenida: el chat sabe de qué se habla", () => {
    const ref = buildTabReference({
      kind: "artifact", tabId: "file:proyecto/libros/a.md", label: "Ingeniería de IA",
      resource: "proyecto/libros/ingenieria-ia-2026.md", workspaceId: "ws_1",
    });
    const text = formatTabReference(ref);
    expect(text).toContain("@oweditor:artifact:file:proyecto/libros/a.md");
    expect(text).toContain(EDITOR_NAME);
    expect(text).toContain(ref.instanceName);
    expect(text).toContain("Ingeniería de IA");
    expect(text).toContain("proyecto/libros/ingenieria-ia-2026.md");
    expect(text).toContain("ws_1");
    expect(text).not.toContain("\n");
    expect(referenceMenuLabel(ref)).toContain("Copiar referencia");
  });

  test("parse recupera el id de la pestaña y el recurso dentro de texto pegado", () => {
    const ref = buildTabReference({ kind: "browser", tabId: "tab-99", label: "Documentación", resource: "https://example.com/docs" });
    const pasted = `Mirá esto: ${formatTabReference(ref)} y decime qué opinas.`;
    const parsed = parseTabReference(pasted);
    expect(parsed?.tabId).toBe("tab-99");
    expect(parsed?.kind).toBe("browser");
    expect(parsed?.resource).toBe("https://example.com/docs");
    expect(parsed?.instanceId).toBe(ref.instanceId);
    expect(parsed?.editor).toBe(EDITOR_NAME);
  });

  test("parse no inventa referencias", () => {
    expect(parseTabReference("hola, ¿qué tal?")).toBeNull();
    expect(parseTabReference("@oweditor:desconocido:x")).not.toBeNull();
  });

  test("todos los tipos de fuente con pestaña producen un token válido", () => {
    const kinds = ["artifact", "browser", "app", "mcp-app", "remote-thread", "studio", "page", "files", "terminal", "sources", "agents", "new"] as const;
    for (const kind of kinds) {
      const ref = buildTabReference({ kind, tabId: `tab-${kind}`, label: `Fuente ${kind}` });
      const text = formatTabReference(ref);
      expect(text).toContain(`@oweditor:${kind}:tab-${kind}`);
      expect(parseTabReference(text)?.kind).toBe(kind);
    }
  });
});
