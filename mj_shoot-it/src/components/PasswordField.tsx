import { type KeyboardEvent, type Ref, useState } from "react";
import "../styles/PasswordField.css";

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  minLength?: number;
  maxLength?: number;
  help?: string;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
};

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  name,
  placeholder = "Enter your password",
  required = true,
  disabled = false,
  minLength,
  maxLength,
  help,
  error,
  inputRef,
}: Props) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  // Always mask while disabled (for example, during form submission).
  const revealed = visible && !disabled;

  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const capsId = `${id}-caps`;

  const describedBy =
    [help && helpId, error && errorId, capsLock && capsId]
      .filter(Boolean)
      .join(" ") || undefined;

  const toggleLabel = `${revealed ? "Hide" : "Show"} ${label.toLowerCase()}`;

  function detectCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    // Some autofill tools fire synthetic key events without getModifierState.
    setCapsLock(event.getModifierState?.("CapsLock") ?? false);
  }

  return (
    <div className="field flex flex-col gap-2 text-sm font-semibold">
      <label htmlFor={id} className="text-ma-forest">
        {label}
      </label>

      <div
        className="pf-control relative rounded-ma-md"
        data-invalid={error ? true : undefined}
      >
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={revealed ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={detectCapsLock}
          onKeyUp={detectCapsLock}
          onBlur={() => setCapsLock(false)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          minLength={minLength}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`block min-h-[46px] w-full rounded-ma-md border bg-ma-panel py-2.5 pl-3.5 pr-12 font-normal text-ma-forest outline-none transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none placeholder:text-ma-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 [&::-ms-clear]:hidden [&::-ms-reveal]:hidden ${
            error
              ? "border-red-700 focus-visible:outline-red-700"
              : "border-ma-border hover:enabled:border-ma-muted focus-visible:outline-ma-earth"
          }`}
        />

        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          // Keeps focus and the mobile keyboard on the input when clicked.
          onMouseDown={(event) => event.preventDefault()}
          disabled={disabled}
          aria-label={toggleLabel}
          aria-controls={id}
          title={toggleLabel}
          className="pf-toggle absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-ma-md text-ma-muted transition-colors hover:text-ma-forest motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60"
        >
          <VisibilityIcon revealed={revealed} />
        </button>
      </div>

      {/* The live region stays mounted so screen readers announce changes. */}
      <output aria-live="polite" className="empty:-mt-2">
        {capsLock ? (
          <span
            id={capsId}
            className="pf-message m-0 text-[13px] font-normal text-ma-earth"
          >
            Caps Lock is on
          </span>
        ) : null}
      </output>

      {help ? (
        <p
          id={helpId}
          className="field-help m-0 text-[13px] font-normal leading-relaxed text-ma-muted"
        >
          {help}
        </p>
      ) : null}

      {error ? (
        <p
          id={errorId}
          className="field-error pf-message m-0 text-sm font-normal text-red-800"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

const iconProps = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

function VisibilityIcon({ revealed }: { revealed: boolean }) {
  return (
    <svg {...iconProps} className="pf-eye" data-revealed={revealed}>
      <title>Toggle password visibility</title>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle className="pf-pupil" cx="12" cy="12" r="3" />
      <path className="pf-slash" d="M3 3l18 18" pathLength={1} />
    </svg>
  );
}
