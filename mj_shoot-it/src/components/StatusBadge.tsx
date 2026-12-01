import type { ReactNode } from "react";

/** A persistent state label: colour supports the words, never replaces them. */
export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning";
  children: ReactNode;
}) {
  return (
    <span className="state-label" data-tone={tone}>
      <span aria-hidden="true">
        {tone === "success" ? "✓" : tone === "warning" ? "!" : "·"}
      </span>
      {children}
    </span>
  );
}
