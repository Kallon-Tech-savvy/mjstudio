import {
  type TouchEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const MAX_SCALE = 4;
const DOUBLE_TAP_MS = 300;
const SWIPE_PX = 48;
const CLOSE_PX = 96;

type View = { scale: number; x: number; y: number };
const RESET: View = { scale: 1, x: 0, y: 0 };

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

const distance = (event: TouchEvent) => {
  const [a, b] = [event.touches[0], event.touches[1]];
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
};

/**
 * Touch gestures for the full-screen viewer: pinch and double-tap to zoom,
 * drag to pan while zoomed, swipe sideways to move, swipe down to close.
 * Sideways and down swipes only count at normal size, so zooming never
 * changes the photograph by accident.
 */
export function useViewerGestures({
  disabled,
  resetKey,
  onNext,
  onPrevious,
  onClose,
}: {
  disabled: boolean;
  resetKey: string;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>(RESET);
  const viewRef = useRef<View>(RESET);
  const state = useRef({
    mode: "none" as "none" | "single" | "pinch",
    startX: 0,
    startY: 0,
    startDistance: 1,
    startView: RESET,
    lastTap: 0,
    moved: false,
  });
  const apply = useCallback((next: View) => {
    viewRef.current = next;
    setView(next);
  }, []);

  // A new photograph always opens at normal size.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the photograph changes
  useEffect(() => apply(RESET), [resetKey]);

  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (disabled) return;
    const gesture = state.current;
    gesture.startView = viewRef.current;
    gesture.moved = false;
    if (event.touches.length >= 2) {
      gesture.mode = "pinch";
      gesture.startDistance = Math.max(distance(event), 1);
      return;
    }
    gesture.mode = "single";
    gesture.startX = event.touches[0].clientX;
    gesture.startY = event.touches[0].clientY;
  };

  const onTouchMove = (event: TouchEvent<HTMLElement>) => {
    if (disabled) return;
    const gesture = state.current;
    if (gesture.mode === "pinch" && event.touches.length >= 2) {
      gesture.moved = true;
      const scale = clamp(
        gesture.startView.scale * (distance(event) / gesture.startDistance),
        1,
        MAX_SCALE,
      );
      apply(scale === 1 ? RESET : { ...gesture.startView, scale });
      return;
    }
    if (gesture.mode === "single" && viewRef.current.scale > 1) {
      const touch = event.touches[0];
      const rect = event.currentTarget.getBoundingClientRect();
      const limitX = ((viewRef.current.scale - 1) * rect.width) / 2;
      const limitY = ((viewRef.current.scale - 1) * rect.height) / 2;
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;
      if (Math.abs(dx) + Math.abs(dy) > 6) gesture.moved = true;
      apply({
        scale: viewRef.current.scale,
        x: clamp(gesture.startView.x + dx, -limitX, limitX),
        y: clamp(gesture.startView.y + dy, -limitY, limitY),
      });
    }
  };

  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    if (disabled) return;
    const gesture = state.current;
    if (gesture.mode === "pinch") {
      if (event.touches.length === 0) gesture.mode = "none";
      return;
    }
    if (gesture.mode !== "single") return;
    gesture.mode = "none";
    const touch = event.changedTouches[0];
    const dx = (touch?.clientX ?? gesture.startX) - gesture.startX;
    const dy = (touch?.clientY ?? gesture.startY) - gesture.startY;

    if (viewRef.current.scale === 1) {
      if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) onNext();
        else onPrevious();
        return;
      }
      if (dy >= CLOSE_PX && dy > Math.abs(dx) * 1.5) {
        onClose();
        return;
      }
    }
    if (!gesture.moved && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      const now = Date.now();
      if (now - gesture.lastTap < DOUBLE_TAP_MS) {
        gesture.lastTap = 0;
        apply(viewRef.current.scale > 1 ? RESET : { scale: 2.5, x: 0, y: 0 });
      } else gesture.lastTap = now;
    }
  };

  const onDoubleClick = () =>
    apply(viewRef.current.scale > 1 ? RESET : { scale: 2.5, x: 0, y: 0 });

  return {
    zoomed: view.scale > 1,
    imageStyle: {
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
      transition:
        state.current.mode === "none" ? "transform 150ms ease" : "none",
    },
    handlers: { onTouchStart, onTouchMove, onTouchEnd, onDoubleClick },
  };
}
