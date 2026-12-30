import { Check } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { Icon } from "@/design-system/Icon";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  confirmed?: boolean;
  successLabel?: string;
};

/** Visual feedback follows explicit action state, never the click itself. */
export function ActionButton({
  busy = false,
  confirmed = false,
  successLabel,
  children,
  className = "",
  disabled,
  ...props
}: Props) {
  return (
    <button
      type="button"
      {...props}
      className={`action-button relative inline-flex min-h-11 items-center justify-center gap-2 rounded-ma-md px-[18px] py-2 font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-feedback={busy ? "pending" : confirmed ? "success" : "idle"}
    >
      {busy || confirmed ? (
        <span className="action-button-indicator" aria-hidden="true">
          {confirmed && !busy ? <Icon icon={Check} size="sm" /> : null}
        </span>
      ) : null}
      <span className="action-button-label inline-flex items-center justify-center gap-2">
        {confirmed && !busy && successLabel ? successLabel : children}
      </span>
    </button>
  );
}
