/** Drag payload type: carries the id of the dish being moved to another category. */
export const DISH_DRAG_TYPE = "application/x-cloudix-dish";

export function isDishDrag(dataTransfer: DataTransfer): boolean {
  return dataTransfer.types.includes(DISH_DRAG_TYPE);
}
