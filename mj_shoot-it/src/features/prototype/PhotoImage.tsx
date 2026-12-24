import { cx } from "./cx";
import { ProofWatermark } from "./ProofWatermark";
import type { PhotoRow } from "./types";

interface PhotoImageProps {
  photo: PhotoRow;
  /** Clean delivery: replacement (uploaded or mock-graded) and no watermark. */
  clean?: boolean;
  alt?: string;
  className?: string;
  loading?: "eager" | "lazy";
}

export function PhotoImage({
  photo,
  clean = false,
  alt,
  className,
  loading = "lazy",
}: PhotoImageProps) {
  const uploaded =
    photo.replacement?.kind === "upload" ? photo.replacement.url : null;
  const mockGrade = clean && photo.replacement?.kind === "mock";
  return (
    <span className={cx("dr-media", mockGrade && "dr-graded", className)}>
      <img
        src={clean && uploaded ? uploaded : photo.src}
        alt={alt ?? photo.alt}
        loading={loading}
        draggable={false}
      />
      {clean ? null : <ProofWatermark />}
    </span>
  );
}
