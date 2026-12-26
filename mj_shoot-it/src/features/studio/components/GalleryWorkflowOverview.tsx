import { Check } from "lucide-react";
import { Icon } from "@/design-system/Icon";
import "./GalleryWorkflowOverview.css";
import { ArrowIcon } from "@/components/ArrowIcon";

type Props = {
  photoCount: number;
  hasAccess: boolean;
  published: boolean;
  waitingForPhotos: boolean;
  selectionSubmitted: boolean;
  finalReleased: boolean;
  preparedForRelease: boolean;
  canManageAccess: boolean;
  hasFreshInvitation: boolean;
};

export function GalleryWorkflowOverview({
  photoCount,
  hasAccess,
  published,
  waitingForPhotos,
  selectionSubmitted,
  finalReleased,
  preparedForRelease,
  canManageAccess,
  hasFreshInvitation,
}: Props) {
  const steps = [
    {
      label: "Photographs",
      href: "#photo-upload",
      complete: photoCount > 0 && !waitingForPhotos,
    },
    { label: "Client access", href: "#client-access", complete: hasAccess },
    { label: "Publish", href: "#gallery-publication", complete: published },
  ];
  const currentStep = steps.findIndex((step) => !step.complete);
  const setupStep = currentStep >= 0 ? steps[currentStep] : null;
  const nextStep =
    !canManageAccess && !hasAccess && setupStep?.href === "#client-access"
      ? null
      : published && hasAccess
        ? hasFreshInvitation
          ? { label: "Share invitation", href: "#client-access" }
          : finalReleased
            ? { label: "Client feedback", href: "#client-feedback" }
            : preparedForRelease
              ? { label: "Release final set", href: "#final-delivery" }
              : selectionSubmitted
                ? { label: "Review selection", href: "#client-selection" }
                : { label: "Client feedback", href: "#client-feedback" }
        : waitingForPhotos
          ? { label: "Check uploads", href: "#saved-photos" }
          : setupStep;
  const heading = published
    ? !hasAccess
      ? "Gallery needs an active link"
      : finalReleased
        ? "Final photographs delivered"
        : "Gallery is live"
    : "Prepare for your client";
  const introduction = published
    ? hasAccess
      ? finalReleased
        ? "Final set released. Download access follows each client’s link."
        : selectionSubmitted
          ? "Client choices received. Review them here; prepare a final set only if needed."
          : "Your client can open the gallery. Selection and downloads follow your settings; a final set is optional."
      : "This gallery is published but needs an active client link."
    : waitingForPhotos
      ? "Photos are still being prepared. Check their status before publishing."
      : "Your draft stays private until you publish. Add photos and set client access first.";

  return (
    <nav className="gallery-workflow" aria-label="Gallery setup">
      <div className="gallery-workflow-heading">
        <div>
          <p className="eyebrow">Next step</p>
          <h2 title={introduction}>{heading}</h2>
        </div>
        {nextStep ? (
          <a
            className="gallery-workflow-next primary-button"
            href={nextStep.href}
          >
            {nextStep.label} <ArrowIcon />
          </a>
        ) : null}
      </div>

      <details
        open={!published || !hasAccess}
        className="workflow-progress-details"
      >
        <summary>Setup progress</summary>
        <ol className="gallery-workflow-steps">
          {steps.map((step, index) => {
            const state = step.complete
              ? "complete"
              : index === currentStep
                ? "current"
                : "upcoming";

            return (
              <li
                className={`gallery-workflow-step is-${state}`}
                key={step.label}
              >
                <a
                  href={step.href}
                  aria-current={index === currentStep ? "step" : undefined}
                >
                  <span className="gallery-workflow-marker" aria-hidden="true">
                    {step.complete ? (
                      <Icon icon={Check} size="sm" />
                    ) : (
                      String(index + 1).padStart(2, "0")
                    )}
                  </span>
                  <span className="gallery-workflow-label">{step.label}</span>
                  <span className="gallery-workflow-state">
                    {step.complete
                      ? "Complete"
                      : index === currentStep
                        ? "Next"
                        : "Upcoming"}
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </details>
    </nav>
  );
}
