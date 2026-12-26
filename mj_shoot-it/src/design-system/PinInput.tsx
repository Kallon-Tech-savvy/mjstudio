import { Input, Label, TextField } from "react-aria-components";

/** One real input over six boxes, so paste and one-time-code autofill work. */
export function PinInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      className="pin-field"
      value={value}
      isRequired
      onChange={(next) => onChange(next.replace(/\D/g, "").slice(0, 6))}
    >
      <Label>{label}</Label>
      <div className="pin-boxes">
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
        />
        {[0, 1, 2, 3, 4, 5].map((slot) => (
          <span
            key={slot}
            aria-hidden="true"
            className={slot === Math.min(value.length, 5) ? "is-active" : ""}
          >
            {value[slot] ?? ""}
          </span>
        ))}
      </div>
    </TextField>
  );
}
