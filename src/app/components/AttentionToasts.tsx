import { ReceiptText, ShoppingBag, X } from "lucide-react";
import type { AttentionNotice } from "../lib/attentionNotices";

interface AttentionToastsProps {
  notices: readonly AttentionNotice[];
  /** Venta keeps the cart and its Cobrar button in this corner. */
  besideCart: boolean;
  onOpen: (notice: AttentionNotice) => void;
  onDismiss: (id: string) => void;
}

/** Notices in the bottom right corner. They never time out: only the X closes them. */
export function AttentionToasts({ notices, besideCart, onOpen, onDismiss }: AttentionToastsProps) {
  if (notices.length === 0) return null;
  return (
    <ul
      aria-label="Avisos"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-40 flex max-h-[60vh] w-[min(20rem,calc(100vw-2rem))] flex-col gap-2 overflow-y-auto ${
        besideCart ? "lg:right-[396px]" : ""
      }`}
    >
      {notices.map((notice) => {
        const Icon = notice.kind === "bill" ? ReceiptText : ShoppingBag;
        return (
          <li
            key={notice.id}
            className="flex shrink-0 items-stretch rounded-xl border-2 border-primary bg-card text-foreground shadow-2xl"
          >
            <button
              type="button"
              onClick={() => onOpen(notice)}
              className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-l-xl px-3 py-2 text-left hover:bg-muted"
            >
              <Icon className="size-5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold">{notice.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{notice.detail}</span>
              </span>
            </button>
            <button
              type="button"
              aria-label={`Quitar aviso: ${notice.title}`}
              onClick={() => onDismiss(notice.id)}
              className="flex w-11 shrink-0 cursor-pointer items-center justify-center rounded-r-xl text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
