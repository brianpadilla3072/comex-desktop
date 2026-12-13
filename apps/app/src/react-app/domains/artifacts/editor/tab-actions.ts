/** Context-menu actions for a tab, shared by both tab bars.
 *
 * Pure data: `MenuAction` descriptors plus explicit callbacks. Keeping this
 * out of the components makes the "Copiar referencia" option testable even
 * when Electron renders the menu natively (outside the DOM).
 */

import type { MenuAction } from "@/components/ui/action-menu-model";
import { formatTabReference, type TabReference } from "./identity";

export type TabActionHandlers = {
  onCopied?: (message: string) => void;
  onClose?: () => void;
  onBrowserOptions?: () => void;
};

export const TAB_ACTION_IDS = {
  copyReference: "copy-reference",
  copyInstanceName: "copy-instance-name",
  browserOptions: "browser-options",
  closeTab: "close-tab",
} as const;

function copy(text: string, message: string, onCopied?: (message: string) => void): void {
  void navigator.clipboard?.writeText(text)?.then(() => onCopied?.(message))?.catch(() => onCopied?.("No se pudo copiar"));
}

export function buildTabActions(ref: TabReference, handlers: TabActionHandlers = {}): MenuAction[] {
  const actions: MenuAction[] = [
    { type: "item", id: TAB_ACTION_IDS.copyReference, label: "Copiar referencia", onSelect: () => copy(formatTabReference(ref), "Referencia copiada · pegala en el chat", handlers.onCopied) },
    { type: "item", id: TAB_ACTION_IDS.copyInstanceName, label: "Copiar nombre de la instancia", onSelect: () => copy(ref.instanceName, "Nombre de instancia copiado", handlers.onCopied) },
  ];
  if (handlers.onBrowserOptions) {
    actions.push({ type: "item", id: TAB_ACTION_IDS.browserOptions, label: "Opciones del navegador…", onSelect: handlers.onBrowserOptions });
  }
  actions.push(
    { type: "separator" },
    { type: "item", id: TAB_ACTION_IDS.closeTab, label: "Cerrar pestaña", onSelect: handlers.onClose ?? (() => {}) },
  );
  return actions;
}
