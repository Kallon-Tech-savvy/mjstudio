import { type ReactNode, useEffect, useRef } from "react";

import { PublicInformationLinks } from "./PublicInformationLinks";

export function AuthLayout({
  title,
  description,
  pageTitle,
  eyebrow = "Photographer workspace",
  children,
}: {
  title: string;
  description: string;
  pageTitle: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previous = document.title;
    document.title = `${pageTitle} · MJ Studio`;
    return () => {
      document.title = previous;
    };
  }, [pageTitle]);
  useEffect(() => {
    if (title) heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <main className="page-shell auth-shell">
      <div className="panel auth-panel">
        <div className="panel-header">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="auth-page-heading" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <p className="muted">{description}</p>
        </div>
        {children}
        <PublicInformationLinks />
      </div>
    </main>
  );
}
