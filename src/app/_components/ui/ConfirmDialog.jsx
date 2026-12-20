"use client";

import { AlertTriangle, X } from "lucide-react";
import { useEffect, useRef } from "react";

export default function ConfirmDialog({
  open,
  title = "Confirm action",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  busy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const isDanger = variant === "danger";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel?.();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) {
          onCancel?.();
        }
      }}
      className="fixed inset-0 z-[200] m-auto w-[min(92vw,28rem)] overflow-visible bg-transparent p-0 text-surface-foreground backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="w-full rounded-2xl border border-border bg-surface p-6 text-surface-foreground shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                isDanger
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "bg-primary/10 text-primary"
              }`}
            >
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <h2 id="confirm-dialog-title" className="text-base font-bold">
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close"
            className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </div>

        {message && (
          <p className="mt-3 text-sm leading-6 text-muted">{message}</p>
        )}

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground transition hover:bg-accent disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition hover:opacity-90 disabled:opacity-50 ${
              isDanger
                ? "bg-rose-600 text-white"
                : "bg-primary text-primary-foreground"
            }`}
          >
            {busy ? "Please wait…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
