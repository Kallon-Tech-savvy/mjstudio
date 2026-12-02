import { type Ref, useState } from "react";

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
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
  disabled,
  minLength,
  maxLength,
  help,
  error,
  inputRef,
}: Props) {
  const [visible, setVisible] = useState(false);
  const descriptions = [help ? `${id}-help` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field flex flex-col gap-2 text-sm font-semibold">
      <label htmlFor={id} className="text-ma-forest">
        {label}
      </label>
      <div className="password-control flex items-stretch gap-2">
        <input
          className="min-h-[46px] min-w-0 w-full flex-1 rounded-ma-md border border-ma-border bg-ma-panel px-3.5 py-2.5 text-ma-forest outline-none transition-colors placeholder:text-ma-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60"
          id={id}
          ref={inputRef}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
          disabled={disabled}
          minLength={minLength}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={descriptions || undefined}
          placeholder="••••••••"
        />
        <button
          type="button"
          className="secondary-button password-toggle inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-ma-md px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60"
          disabled={disabled}
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          aria-controls={id}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? "Hide" : "Show"}
          {label === "Password" ? " password" : ""}
        </button>
      </div>
      {help ? (
        <p
          id={`${id}-help`}
          className="field-help m-0 text-[13px] font-normal leading-relaxed text-ma-muted"
        >
          {help}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${id}-error`}
          className="field-error m-0 text-sm font-normal text-red-800"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
