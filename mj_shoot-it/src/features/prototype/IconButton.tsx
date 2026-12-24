import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "./cx";

type IconButtonVariant = "surface" | "solid" | "glass" | "ghost";
type IconButtonTone = "neutral" | "emerald" | "amber";

export interface IconButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "children" | "aria-label" | "title" | "type"
  > {
  /** Accessible name. Also becomes the native tooltip unless tooltip is set. */
  label: string;
  tooltip?: string;
  icon: LucideIcon;
  variant?: IconButtonVariant;
  tone?: IconButtonTone;
  pressed?: boolean;
  badge?: string | number;
  badgeAlert?: boolean;
  type?: "button" | "submit";
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  label,
  tooltip,
  icon: Icon,
  variant = "surface",
  tone = "neutral",
  pressed,
  badge,
  badgeAlert = false,
  type = "button",
  className,
  ref,
  ...buttonProps
}: IconButtonProps) {
  const hasBadge = badge !== undefined && badge !== "";
  return (
    <button
      {...buttonProps}
      ref={ref}
      type={type}
      aria-label={label}
      title={tooltip ?? label}
      aria-pressed={pressed}
      className={cx(
        "dr-iconbtn",
        `dr-iconbtn--${variant}`,
        `dr-iconbtn--${tone}`,
        className,
      )}
    >
      <Icon
        className="dr-iconbtn__icon"
        aria-hidden="true"
        focusable="false"
        strokeWidth={1.75}
        size={20}
      />
      {hasBadge ? (
        <span
          className={cx(
            "dr-iconbtn__badge",
            badgeAlert && "dr-iconbtn__badge--alert",
          )}
          aria-hidden="true"
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}
