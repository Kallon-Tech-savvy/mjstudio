type LoadingScreenProps = {
  /** What is loading, in plain words. Read out to assistive tech. */
  label: string;
};

/** Page-level loading state: no card, just a calm shutter mark and a label. */
export function LoadingScreen({ label }: LoadingScreenProps) {
  return (
    <output className="loading-screen" aria-live="polite">
      <svg
        className="loading-mark"
        viewBox="0 0 48 48"
        width="48"
        height="48"
        aria-hidden="true"
        focusable="false"
      >
        <circle className="loading-mark-ring" cx="24" cy="24" r="20" />
        <circle className="loading-mark-arc" cx="24" cy="24" r="20" />
        <circle className="loading-mark-core" cx="24" cy="24" r="6" />
      </svg>
      <span className="loading-label">{label}</span>
    </output>
  );
}
