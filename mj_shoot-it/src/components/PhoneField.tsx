import { useEffect, useId, useState } from "react";
import {
  COUNTRY_CODES,
  dialForCountry,
  primaryCountryForDial,
} from "@/lib/country-codes";
import { joinPhone, splitPhone } from "@/lib/phone";

type PhoneFieldProps = {
  /** Visible label for the number box. */
  label: string;
  /** Full number such as +23276123456, or an empty string. */
  value: string;
  onChange: (value: string) => void;
  /** Calling code chosen when the value is empty, such as +232. */
  defaultDial?: string;
  disabled?: boolean;
  help?: string;
  className?: string;
};

const composed = (nextDial: string, nextText: string) =>
  nextText.trim().startsWith("+")
    ? nextText.replace(/[\s().-]/g, "")
    : joinPhone(nextDial, nextText);

/**
 * A country code you pick from a list, and a number you type. Typing or
 * pasting a full "+…" number picks the matching country for you.
 */
export function PhoneField({
  label,
  value,
  onChange,
  defaultDial = "+232",
  disabled,
  help,
  className = "field",
}: PhoneFieldProps) {
  const id = useId();
  const initial = splitPhone(value, defaultDial);
  const [dial, setDial] = useState(initial.dial);
  // Which country is shown. Several share a code (+1, +44), so it is kept apart.
  const [country, setCountry] = useState(primaryCountryForDial(initial.dial));
  // What is in the box. It starts with "+" only while someone is still typing
  // a full international number that has not matched a country yet.
  const [text, setText] = useState(initial.national);

  // Follow the value when the parent changes it (for example a different client).
  useEffect(() => {
    if (composed(dial, text) === value.replace(/[\s().-]/g, "")) return;
    const next = splitPhone(value, defaultDial);
    setDial(next.dial);
    setCountry(primaryCountryForDial(next.dial));
    setText(next.national);
  }, [value, defaultDial, dial, text]);

  const update = (
    nextDial: string,
    nextText: string,
    chosenCountry = country,
  ) => {
    let finalDial = nextDial;
    let finalText = nextText;
    const compact = nextText.replace(/[\s().-]/g, "");
    if (compact.startsWith("+")) {
      // Once the country is recognised, move it into the picker.
      const parts = splitPhone(compact, nextDial);
      if (compact.startsWith(parts.dial)) {
        finalDial = parts.dial;
        finalText = parts.national;
      }
    }
    setDial(finalDial);
    // Keep a chosen country while its code is unchanged (Canada stays Canada).
    setCountry(
      dialForCountry(chosenCountry) === finalDial
        ? chosenCountry
        : primaryCountryForDial(finalDial),
    );
    setText(finalText);
    onChange(composed(finalDial, finalText));
  };

  return (
    <div className={className}>
      <label htmlFor={`${id}-number`}>{label}</label>
      <div className="phone-field">
        <select
          aria-label="Country code"
          value={country}
          disabled={disabled}
          onChange={(event) => {
            update(
              dialForCountry(event.target.value),
              text,
              event.target.value,
            );
          }}
        >
          {COUNTRY_CODES.map((option) => (
            <option key={option.name} value={option.name}>
              {option.name} ({option.dial})
            </option>
          ))}
        </select>
        <input
          id={`${id}-number`}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          maxLength={40}
          value={text}
          disabled={disabled}
          aria-describedby={help ? `${id}-help` : undefined}
          onChange={(event) => update(dial, event.target.value)}
        />
      </div>
      {help ? (
        <p id={`${id}-help`} className="field-help">
          {help}
        </p>
      ) : null}
    </div>
  );
}
