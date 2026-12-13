/** @jsxImportSource react */
/**
 * The pending-annotations pill ("N anotaciones") shown above the composer.
 * Hovering or focusing it opens the card with every marked passage: the
 * selected text, the person's comment, and edit/delete actions. Annotations
 * ride along with the next message sent in this session (see buildDraft in
 * session-surface) and are cleared once captured.
 */
import * as React from "react";
import { Check, MessageSquareText, Pencil, Trash2, X } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  annotationStoreKey,
  useMessageAnnotationsStore,
  useSessionAnnotations,
} from "./annotations-store";

export function MessageAnnotationsPill({ workspaceId, sessionId }: { workspaceId: string; sessionId: string }) {
  const annotations = useSessionAnnotations(workspaceId, sessionId);
  const key = annotationStoreKey(workspaceId, sessionId);
  const [pinned, setPinned] = React.useState(false);
  const [hoverOpen, setHoverOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const editRef = React.useRef<HTMLTextAreaElement | null>(null);
  const open = pinned || hoverOpen;

  if (annotations.length === 0) return null;

  // The card is portaled outside this wrapper, so hover/focus intent is tracked across both
  // zones (trigger area and card) instead of one CSS group.
  const leaveZone = (event: React.MouseEvent<Element> | React.FocusEvent<Element>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Element) || !next.closest("[data-annotations-zone]")) setHoverOpen(false);
  };

  const startEdit = (id: string) => {
    setEditingId(id);
  };
  const saveEdit = () => {
    if (!editingId) return;
    useMessageAnnotationsStore.getState().updateAnnotationComment(key, editingId, (editRef.current?.value ?? "").trim());
    setEditingId(null);
  };

  return (
    <Popover open={open} onOpenChange={(next) => { if (!next) setHoverOpen(false); }}>
    <div
      className="px-4 pt-3"
      data-testid="message-annotations-pill"
      data-annotations-zone=""
      onMouseEnter={() => setHoverOpen(true)}
      onMouseLeave={leaveZone}
      onFocus={() => setHoverOpen(true)}
      onBlur={leaveZone}
    >
      <PopoverTrigger render={<button
        type="button"
        aria-label={t("chat_ui.annotations_other", { count: annotations.length })}
        aria-expanded={open}
        onClick={() => setPinned((wasPinned) => !wasPinned)}
        className="flex w-44 flex-col gap-1 rounded-xl border border-border bg-dls-hover px-2.5 py-2 text-left transition-colors hover:bg-dls-active"
      >
        <span className="flex items-center gap-1.5 text-xs font-medium text-dls-text">
          <MessageSquareText className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {annotations.length === 1
              ? t("chat_ui.annotation_one")
              : t("chat_ui.annotations_other", { count: annotations.length })}
          </span>
          {pinned ? <X className="size-3.5 shrink-0" aria-hidden /> : null}
        </span>
        <span className="line-clamp-3 text-[11px] leading-4 text-dls-secondary">{annotations[0]?.selectedText}</span>
        {annotations[0]?.comment ? (
          <span className="line-clamp-1 text-[11px] leading-4 text-dls-text/80">{annotations[0].comment}</span>
        ) : null}
      </button>} />
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        data-annotations-zone=""
        aria-label={t("chat_ui.annotations_other", { count: annotations.length })}
        onMouseEnter={() => setHoverOpen(true)}
        onMouseLeave={leaveZone}
        onFocus={() => setHoverOpen(true)}
        onBlur={leaveZone}
        className="w-[min(24rem,calc(100vw-2rem))] p-3"
      >
        <ol className="flex max-h-80 flex-col gap-3 overflow-y-auto">
          {annotations.map((annotation, index) => (
            <li key={annotation.id} className="flex gap-2 text-xs leading-5" data-testid="message-annotation-item">
              <span className="shrink-0 text-muted-foreground">{index + 1}.</span>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-5 break-words">
                  <span className="text-muted-foreground">{t("chat_ui.annotation_selected_text")} </span>
                  {annotation.selectedText}
                </p>
                {editingId === annotation.id ? (
                  <div className="mt-1.5 flex flex-col gap-1.5">
                    <span className="text-muted-foreground">{t("chat_ui.annotation_user_comment")}</span>
                    <textarea
                      autoFocus
                      ref={editRef}
                      defaultValue={annotation.comment}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); saveEdit(); }
                        if (event.key === "Escape") setEditingId(null);
                      }}
                      rows={3}
                      aria-label={t("chat_ui.annotation_user_comment")}
                      className="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <Button type="button" variant="ghost" size="xs" onClick={() => setEditingId(null)}>
                        <X className="size-3" />{t("common.cancel")}
                      </Button>
                      <Button type="button" size="xs" onClick={saveEdit}>
                        <Check className="size-3" />{t("common.save")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 break-words">
                    <span className="text-muted-foreground">{t("chat_ui.annotation_user_comment")}</span>
                    <br />
                    {annotation.comment || "—"}
                  </p>
                )}
              </div>
              {editingId !== annotation.id ? (
                <span className="flex shrink-0 items-start gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("chat_ui.edit_annotation")}
                    title={t("chat_ui.edit_annotation")}
                    onClick={() => startEdit(annotation.id)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("chat_ui.delete_annotation")}
                    title={t("chat_ui.delete_annotation")}
                    onClick={() => {
                      if (editingId === annotation.id) setEditingId(null);
                      useMessageAnnotationsStore.getState().removeAnnotation(key, annotation.id);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </PopoverContent>
    </div>
    </Popover>
  );
}
