import { useId } from "react";

export function ProofWatermark() {
  const patternId = `dr-wm-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className="dr-watermark" aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id={patternId}
          width="176"
          height="104"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-26)"
        >
          <text x="4" y="32" className="dr-watermark__text">
            MJ STUDIO
          </text>
          <text
            x="4"
            y="48"
            className="dr-watermark__text dr-watermark__text--small"
          >
            PROOF
          </text>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}
