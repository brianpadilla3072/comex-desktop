/** @jsxImportSource react */
/**
 * Codex-style selection actions over transcript text: selecting a passage
 * inside a chat message opens a small toolbar by the selection —
 * "Añadir al chat" (annotation: a comment pinned to that passage, shown as
 * the "N anotaciones" pill above the composer and sent with the next
 * message), "Más detalles" (quote the passage into the composer), and
 * "Preguntar en el chat lateral" (side chat prefilled with the passage).
 */
import * as React from "react";
import { Info, PanelRight, Plus, X } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { useMessageList } from "@/components/chat/message-list-provider";
import {
  createMessageAnnotationId,
  useMessageAnnotationsStore,
} from "@/react-app/domains/session/surface/composer/annotations-store";

type SelectionAnchor = {
  messageId: string;
  text: string;
  left: number;
  top: number;
  placement: "below" | "above";
};

const SELECTION_TEXT_LIMIT = 4000;

function readSelectionAnchor(ownerId?: string): SelectionAnchor | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  const range = selection.getRangeAt(0);
  const startElement = range.startContainer instanceof Element
    ? range.startContainer
    : range.startContainer.parentElement;
  if (!startElement) return null;
  if (startElement.closest('[data-message-selection-actions], textarea, input, select, [contenteditable="true"]')) return null;
  const messageElement = startElement.closest("[data-message-id]");
  if (!messageElement) return null;
  // With several panes (split view) each list instance owns its toolbar:
  // only react to selections inside this instance's marked subtree.
  if (ownerId && !messageElement.closest(`[data-selection-owner="${ownerId}"]`)) return null;
  if (!messageElement.contains(range.startContainer) || !messageElement.contains(range.endContainer)) return null;
  const messageId = messageElement.getAttribute("data-message-id");
  if (!messageId) return null;
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  const placement = rect.bottom > window.innerHeight * 0.72 ? "above" : "below";
  const left = Math.min(Math.max(rect.left + rect.width / 2, 180), Math.max(window.innerWidth - 180, 180));
  return {
    messageId,
    text: text.trim().slice(0, SELECTION_TEXT_LIMIT),
    left,
    top: placement === "below" ? rect.bottom + 8 : rect.top - 8,
    placement,
  };
}

export function MessageSelectionActions({ ownerId }: { ownerId?: string }) {
  const { workspaceId, sessionId, onReplyToMessage, onAskInSideChat, readOnly } = useMessageList();
  const [selection, setSelection] = React.useState<SelectionAnchor | null>(null);
  const [editing, setEditing] = React.useState<SelectionAnchor | null>(null);
  const commentRef = React.useRef<HTMLTextAreaElement | null>(null);
  const editingRef = React.useRef<SelectionAnchor | null>(null);
  editingRef.current = editing;
  const frameRef = React.useRef(0);

  const clearNativeSelection = React.useCallback(() => {
    window.getSelection()?.removeAllRanges();
  }, []);

  const dismiss = React.useCallback(() => {
    setEditing(null);
    setSelection(null);
    clearNativeSelection();
  }, [clearNativeSelection]);

  React.useEffect(() => {
    const update = () => {
      if (editingRef.current) return;
      setSelection(readSelectionAnchor(ownerId));
    };
    const schedule = () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(update);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    const onScrollOrResize = () => {
      if (!editingRef.current) setSelection(null);
    };
    document.addEventListener("selectionchange", schedule);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      cancelAnimationFrame(frameRef.current);
      document.removeEventListener("selectionchange", schedule);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [dismiss, ownerId]);

  const confirmAnnotation = React.useCallback(() => {
    const anchor = editingRef.current;
    if (!anchor) return;
    useMessageAnnotationsStore.getState().addAnnotation({
      id: createMessageAnnotationId(),
      workspaceId,
      sessionId,
      messageId: anchor.messageId,
      selectedText: anchor.text,
      comment: (commentRef.current?.value ?? "").trim(),
      createdAt: Date.now(),
    });
    dismiss();
  }, [dismiss, sessionId, workspaceId]);

  const keepSelectionOnPress = (event: React.MouseEvent) => event.preventDefault();
  const anchorStyle = (anchor: SelectionAnchor): React.CSSProperties => ({
    left: anchor.left,
    top: anchor.top,
    transform: anchor.placement === "below" ? "translate(-50%, 0)" : "translate(-50%, -100%)",
  });

  if (readOnly) return null;

  return (
    <>
      {editing ? (
        <div
          data-message-selection-actions
          data-testid="message-annotation-editor"
          role="dialog"
          aria-label={t("chat_ui.annotation_user_comment")}
          className="fixed z-50 flex w-80 max-w-[calc(100vw-1rem)] flex-col gap-2 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg"
          style={anchorStyle(editing)}
        >
          <p className="line-clamp-4 text-xs leading-5 text-foreground/90">
            <span className="text-muted-foreground">{t("chat_ui.annotation_selected_text")} </span>
            {editing.text}
          </p>
          <textarea
            autoFocus
            ref={commentRef}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                confirmAnnotation();
              }
              if (event.key === "Escape") {
                event.stopPropagation();
                dismiss();
              }
            }}
            rows={3}
            placeholder={t("chat_ui.annotation_comment_placeholder")}
            aria-label={t("chat_ui.annotation_user_comment")}
            className="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={dismiss}
            >
              <X className="size-3.5" />
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={confirmAnnotation}
            >
              <Plus className="size-3.5" />
              {t("chat_ui.annotation_add")}
            </Button>
          </div>
        </div>
      ) : selection ? (
        <div
          data-message-selection-actions
          data-testid="message-selection-actions"
          role="toolbar"
          aria-label={t("chat_ui.message_actions")}
          className="fixed z-50 flex items-center gap-0.5 rounded-full border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          style={anchorStyle(selection)}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full"
            onMouseDown={keepSelectionOnPress}
            onClick={() => {
              setEditing(selection);
            }}
          >
            <Plus className="size-3.5" />
            {t("chat_ui.add_selection_to_chat")}
          </Button>
          {onReplyToMessage ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onMouseDown={keepSelectionOnPress}
              onClick={() => {
                onReplyToMessage({ messageId: selection.messageId, text: selection.text });
                dismiss();
              }}
            >
              <Info className="size-3.5" />
              {t("chat_ui.selection_more_details")}
            </Button>
          ) : null}
          {onAskInSideChat ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onMouseDown={keepSelectionOnPress}
              onClick={() => {
                onAskInSideChat({ messageId: selection.messageId, text: selection.text });
                dismiss();
              }}
            >
              <PanelRight className="size-3.5" />
              {t("chat_ui.ask_in_side_chat")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
