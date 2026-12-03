import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/design-system/Icon";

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
      {tone === "success" ? (
        <Icon icon={CircleCheck} size="xs" />
      ) : tone === "warning" ? (
        <Icon icon={TriangleAlert} size="xs" />
      ) : (
        <span aria-hidden="true">·</span>
      )}
      {children}
    </span>
  );
}
