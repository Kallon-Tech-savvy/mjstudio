import type { ButtonHTMLAttributes } from "react";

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
      className={`${className} action-button`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-feedback={busy ? "pending" : confirmed ? "success" : "idle"}
    >
      {busy || confirmed ? (
        <span className="action-button-indicator" aria-hidden="true">
          {confirmed && !busy ? "✓" : null}
        </span>
      ) : null}
      <span className="action-button-label">
        {confirmed && !busy && successLabel ? successLabel : children}
      </span>
    </button>
  );
}
