import { describe, expect, test } from "bun:test";
import { buildTabReference, formatTabReference, parseTabReference } from "../src/react-app/domains/artifacts/editor/identity";
import { buildTabActions, TAB_ACTION_IDS } from "../src/react-app/domains/artifacts/editor/tab-actions";
import { serializeMenuActions, dispatchMenuAction } from "../src/components/ui/action-menu-model";

const ref = buildTabReference({
  kind: "artifact", tabId: "file:proyecto/libros/a.md", label: "Ingeniería de IA",
  resource: "proyecto/libros/ingenieria-ia-2026.md",
});

describe("menú contextual de pestañas", () => {
  test("todas las pestañas ofrecen Copiar referencia, nombre y cierre", () => {
    const actions = buildTabActions(ref);
    const items = serializeMenuActions(actions);
    const ids = items.filter(item => item.type === "item").map(item => item.id);
    expect(ids).toContain(TAB_ACTION_IDS.copyReference);
    expect(ids).toContain(TAB_ACTION_IDS.copyInstanceName);
    expect(ids).toContain(TAB_ACTION_IDS.closeTab);
    expect(items.some(item => item.type === "separator")).toBe(true);
    expect(items.find(item => item.id === TAB_ACTION_IDS.copyReference)?.label).toBe("Copiar referencia");
  });

  test("las pestañas del navegador conservan su menú nativo", () => {
    let called = 0;
    const actions = buildTabActions(ref, { onBrowserOptions: () => { called += 1; } });
    expect(serializeMenuActions(actions).some(item => item.id === TAB_ACTION_IDS.browserOptions)).toBe(true);
    void dispatchMenuAction(actions, TAB_ACTION_IDS.browserOptions).then(() => expect(called).toBe(1));
  });

  test("ejecutar Copiar referencia escribe el texto resoluble en el portapapeles", async () => {
    let copied = "";
    const original = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: (text: string) => { copied = text; return Promise.resolve(); } },
    });
    try {
      let notice = "";
      const actions = buildTabActions(ref, { onCopied: message => { notice = message; } });
      const ok = await dispatchMenuAction(actions, TAB_ACTION_IDS.copyReference);
      expect(ok).toBe(true);
      expect(copied).toBe(formatTabReference(ref));
      const parsed = parseTabReference(copied);
      expect(parsed?.tabId).toBe(ref.tabId);
      expect(parsed?.resource).toBe("proyecto/libros/ingenieria-ia-2026.md");
      expect(notice).toContain("Referencia copiada");
    } finally {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: original });
    }
  });

  test("sin clipboard la acción no lanza", async () => {
    const original = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    try {
      const actions = buildTabActions(ref);
      await expect(dispatchMenuAction(actions, TAB_ACTION_IDS.copyReference)).resolves.toBe(true);
    } finally {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: original });
    }
  });
});
