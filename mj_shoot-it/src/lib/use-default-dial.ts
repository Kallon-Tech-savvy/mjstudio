import { useEffect, useState } from "react";
import { getStudioSummary } from "@/lib/api";

/** The studio's preferred calling code, such as +232, once it has loaded. */
export function useDefaultDial(): string {
  const [dial, setDial] = useState("+232");
  useEffect(() => {
    let active = true;
    getStudioSummary()
      .then((summary) => {
        const code = String(summary.defaultContactCountryCode ?? "");
        if (active && /^\+[1-9]\d{0,3}$/.test(code)) setDial(code);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return dial;
}
