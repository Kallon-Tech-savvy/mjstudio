import { Link } from "react-router-dom";
import { BRAND_NAME } from "@/lib/brand";

type BrandLogoProps = {
  to?: string;
  /** Accessible name of the link; defaults to the brand name. */
  label?: string;
  className?: string;
};

/**
 * The one place the brand mark is drawn. Swap the wordmark for the logo image
 * here and every header follows.
 */
export function BrandLogo({
  to = "/",
  label = BRAND_NAME,
  className,
}: BrandLogoProps) {
  return (
    <Link
      to={to}
      className={className ? `home-logo ${className}` : "home-logo"}
      aria-label={label}
    >
      <img
        src="/mj-shoot-it-logo.svg"
        alt={BRAND_NAME}
        className="brand-logo-img"
      />
    </Link>
  );
}
