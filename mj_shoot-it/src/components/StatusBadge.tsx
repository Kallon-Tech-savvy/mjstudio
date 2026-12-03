import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/design-system/Icon";

const toneClasses = {
  neutral: "bg-[var(--state-neutral-bg)] text-[var(--state-neutral-ink)]",
  success: "bg-[var(--state-success-bg)] text-[var(--state-success-ink)]",
  warning: "bg-[var(--state-warning-bg)] text-[var(--state-warning-ink)]",
} as const;

/** A persistent state label: colour supports the words, never replaces them. */
export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof toneClasses;
  children: ReactNode;
}) {
  return (
    <span
      className={`state-label inline-flex items-center gap-[6px] rounded-full px-[10px] py-[6px] text-xs font-semibold ${toneClasses[tone]}`}
      data-tone={tone}
    >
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
