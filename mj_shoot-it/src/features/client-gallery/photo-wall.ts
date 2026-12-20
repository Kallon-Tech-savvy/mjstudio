import { useEffect, useState } from "react";

/** Columns for the photo wall: 2 on phones, then 3, 4 and 5 as space grows. */
export function columnsForWidth(width: number): number {
  if (width >= 1100) return 5;
  if (width >= 820) return 4;
  if (width >= 560) return 3;
  return 2;
}

/** Follows the wall's width; pass the element once it exists (a state value). */
export function useColumnCount(element: HTMLElement | null): number {
  const [count, setCount] = useState(2);
  useEffect(() => {
    if (!element) return;
    const update = () => setCount(columnsForWidth(element.clientWidth));
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return count;
}

/**
 * Place each item in the currently shortest column so the wall stays level
 * and keeps the photographer's order (left to right, then down). Heights come
 * from the photo's own shape, so nothing is measured in the page.
 */
export function distributeIntoColumns<T>(
  items: T[],
  count: number,
  aspectOf: (item: T) => number,
): T[][] {
  const columns: T[][] = Array.from({ length: count }, () => []);
  const heights = new Array<number>(count).fill(0);
  for (const item of items) {
    let target = 0;
    for (let index = 1; index < count; index += 1) {
      if (heights[index] < heights[target]) target = index;
    }
    columns[target].push(item);
    // Height of a card of width 1 is height / width.
    heights[target] += 1 / Math.max(aspectOf(item), 0.1);
  }
  return columns;
}
