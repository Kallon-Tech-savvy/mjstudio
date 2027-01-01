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
    document.title = `${pageTitle} · MJ Shoot_it`;
    return () => {
      document.title = previous;
    };
  }, [pageTitle]);
  useEffect(() => {
    if (title) heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <main className="auth-layout-shell">
      <aside className="auth-layout-visual" aria-hidden="true">
        <div className="auth-layout-mark">
          MJ <span>STUDIO</span>
        </div>
      </aside>
      <section className="auth-layout-content" aria-label={pageTitle}>
        <div className="auth-panel panel">
          <div className="panel-header mb-6 grid gap-3">
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="auth-page-heading" ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <p className="muted mb-0">{description}</p>
          </div>
          {children}
          <PublicInformationLinks />
        </div>
      </section>
    </main>
  );
}
