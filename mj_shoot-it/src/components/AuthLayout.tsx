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
    <main className="mx-auto grid min-h-screen w-full max-w-[1200px] place-items-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="panel auth-panel w-full max-w-[540px] rounded-ma-xl border border-ma-border bg-ma-panel p-6 sm:p-10">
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
    </main>
  );
}
