import {
  formatCurrencyDOP,
  formatExtraDisplay,
  formatOrderItemOptionsSummary,
  groupOrderItems,
} from "../lib/orderItems";
import type { DigitalOrderItem } from "../lib/pedidosTypes";

interface RemoveActions {
  canRemove: boolean;
  busy: boolean;
  isOffline: boolean;
  onCancelItem: (item: DigitalOrderItem) => void;
}

function RemoveItemButton({ item, canRemove, busy, isOffline, onCancelItem }: RemoveActions & { item: DigitalOrderItem }) {
  if (item.status === "cancelled" || !canRemove) return null;
  return (
    <button
      type="button"
      onClick={() => onCancelItem(item)}
      disabled={isOffline || busy}
      aria-label={`Quitar ${item.name_snapshot}`}
      title={isOffline ? "Necesita internet" : undefined}
      className="min-h-11 shrink-0 cursor-pointer rounded-xl border border-border bg-muted px-4 text-sm font-semibold text-foreground transition-colors hover:border-red-500/40 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-red-300"
    >
      Quitar
    </button>
  );
}

function CancelledTag() {
  return (
    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground no-underline">
      Cancelado
    </span>
  );
}

function ExtraLine({ extra, ...actions }: RemoveActions & { extra: DigitalOrderItem }) {
  const isCancelled = extra.status === "cancelled";
  return (
    <li className="flex items-center justify-between gap-2 text-xs">
      <div
        className={`flex items-center gap-2 ${
          isCancelled ? "line-through text-muted-foreground/60" : "text-muted-foreground"
        }`}
      >
        <span>{formatExtraDisplay(extra)}</span>
        {isCancelled && <CancelledTag />}
      </div>
      <RemoveItemButton item={extra} {...actions} />
    </li>
  );
}

function DishLine({ item, extras, ...actions }: RemoveActions & { item: DigitalOrderItem; extras: DigitalOrderItem[] }) {
  const isCancelled = item.status === "cancelled";
  const optionsSummary = formatOrderItemOptionsSummary(item);
  return (
    <li className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div
          className={`flex items-center gap-2 ${
            isCancelled ? "line-through text-muted-foreground/60" : "text-foreground"
          }`}
        >
          <span>
            {item.quantity}× {item.name_snapshot} — {formatCurrencyDOP(item.subtotal)}
          </span>
          {isCancelled && <CancelledTag />}
        </div>
        <RemoveItemButton item={item} {...actions} />
      </div>

      {optionsSummary && (
        <p
          className={`ml-4 text-xs ${
            isCancelled ? "line-through text-muted-foreground/50" : "text-muted-foreground"
          }`}
        >
          {optionsSummary}
        </p>
      )}

      {extras.length > 0 && (
        <ul className="ml-4 space-y-1 border-l-2 border-border/50 pl-2.5">
          {extras.map((extra) => (
            <ExtraLine key={extra.id} extra={extra} {...actions} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Ordered dishes with their extras; each one can be removed on its own. */
export function OrderLines({ lines, ...actions }: RemoveActions & { lines: DigitalOrderItem[] }) {
  return (
    <ul className="mt-3 space-y-2 text-sm">
      {groupOrderItems(lines).map(({ mainItem, extras }) => (
        <DishLine key={mainItem.id} item={mainItem} extras={extras} {...actions} />
      ))}
    </ul>
  );
}
