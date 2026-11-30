import { Link } from "react-router-dom";

export function PublicInformationLinks() {
  return (
    <nav
      className="inline-actions information-links"
      aria-label="Help and privacy"
    >
      <Link to="/support">Contact support</Link>
      <Link to="/privacy">Privacy</Link>
    </nav>
  );
}
