/** @jsxImportSource react */
/**
 * "Copiar referencia" for sidebar sessions and workspaces: one line of plain
 * text the person can paste into a new chat to talk about that session or
 * workspace.
 *
 * A session reference is the composer `[session …]` token, so pasting it
 * turns it into the task chip on send and the agent is told to read that
 * task (see session-reference-token). A workspace has no composer pill, so
 * its reference is a descriptive line carrying the label, the workspaceId
 * and the local path when known.
 */
import type { ReactElement } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { ActionContextMenu } from "@/components/ui/action-context-menu";
import type { MenuAction } from "@/components/ui/action-menu-model";
import { t } from "../../../../i18n";
import { encodeSessionReferenceToken } from "../surface/composer/session-reference-token";

export type SessionCopyReferenceInput = {
  workspaceId: string;
  sessionId: string;
  title?: string;
};

/**
 * The text to copy for a session, or null when there is nothing stable to
 * point at. The `[session …]` token is preferred; ids that cannot survive
 * as token segments fall back to a descriptive line carrying both ids.
 */
export function formatSessionCopyReference(input: SessionCopyReferenceInput): string | null {
  const workspaceId = input.workspaceId.trim();
  const sessionId = input.sessionId.trim();
  if (!workspaceId || !sessionId) return null;
  const token = encodeSessionReferenceToken({ workspaceId, sessionId, title: input.title ?? "" });
  if (token) return token;
  const title = cleanReferenceLabel(input.title ?? "");
  const heading = title ? `Task «${title}»` : "Task";
  return `${heading} (workspaceId: ${workspaceId}, sessionId: ${sessionId})`;
}

export type WorkspaceCopyReferenceInput = {
  workspaceId: string;
  label: string;
  path?: string | null;
};

function cleanReferenceLabel(value: string): string {
  return value.replace(/[«»\[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

/** One descriptive line: label, workspaceId and path when known. */
export function formatWorkspaceCopyReference(input: WorkspaceCopyReferenceInput): string {
  const label = cleanReferenceLabel(input.label);
  const workspaceId = input.workspaceId.trim();
  const parts: string[] = [];
  if (label || workspaceId) parts.push(`Workspace «${label || workspaceId}»`);
  if (workspaceId && label) parts.push(`workspaceId: ${workspaceId}`);
  const path = input.path?.trim();
  if (path) parts.push(`ruta: ${path.replace(/[\r\n]+/g, " ")}`);
  return parts.join(" · ");
}

/** Write plain text to the clipboard; false when the platform refuses. */
export async function writeReferenceToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copy a reference and tell the person where to paste it. */
export async function copyReferenceText(text: string): Promise<void> {
  if (await writeReferenceToClipboard(text)) {
    toast.success(t("workspace_list.reference_copied"));
  } else {
    toast.error(t("workspace_list.reference_copy_failed"));
  }
}

export type CopyReferenceMenuAction = Extract<MenuAction, { type: "item" }>;

/** The single "Copiar referencia" menu action, shared by every surface. */
export function copyReferenceAction(text: string): CopyReferenceMenuAction {
  return {
    type: "item",
    id: "copy-reference",
    label: t("workspace_list.copy_reference"),
    icon: <Copy className="size-4" />,
    onSelect: () => copyReferenceText(text),
  };
}

/** Right-click menu offering only "Copiar referencia" (pinned projects). */
export function CopyReferenceContextMenu({ text, children }: { text: string; children: ReactElement }) {
  return (
    <ActionContextMenu
      actions={[copyReferenceAction(text)]}
      render={children}
      contentClassName="w-56"
    />
  );
}
