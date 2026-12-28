import { useCallback, useEffect, useRef, useState } from "react";

/** Call confirm only after the server (or browser handoff) confirms the action. */
export function useSuccessFeedback<T = boolean>(scope?: string) {
  const [confirmation, setConfirmed] = useState<{
    value: T;
    scope?: string;
  } | null>(null);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reset = useCallback(() => {
    clearTimeout(timer.current);
    if (mounted.current) setConfirmed(null);
  }, []);
  const confirm = useCallback(
    (value: T) => {
      if (!mounted.current) return;
      clearTimeout(timer.current);
      setConfirmed({ value, scope });
      timer.current = setTimeout(() => setConfirmed(null), 30_000);
    },
    [scope],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const confirmed =
    confirmation?.scope === scope ? (confirmation?.value ?? null) : null;
  return { confirmed, confirm, reset };
}
