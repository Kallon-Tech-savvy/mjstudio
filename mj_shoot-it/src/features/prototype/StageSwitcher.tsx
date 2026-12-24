import { cx } from "./cx";

export type StageTabId =
  | "proofing"
  | "studio_queue"
  | "client_review"
  | "final_released";

interface StageTab {
  id: StageTabId;
  label: string;
  title: string;
}

const STAGE_TABS: StageTab[] = [
  { id: "proofing", label: "Proofing", title: "Client proofing and selection" },
  { id: "studio_queue", label: "Queue", title: "Studio approval queue" },
  {
    id: "client_review",
    label: "Review",
    title: "Client re-review with before and after",
  },
  { id: "final_released", label: "Final", title: "Final released gallery" },
];

interface StageSwitcherProps {
  activeTab: StageTabId;
  onSelect: (tab: StageTabId) => void;
}

export function StageSwitcher({ activeTab, onSelect }: StageSwitcherProps) {
  return (
    <header className="dr-topbar">
      <div className="dr-topbar__inner">
        <span className="dr-wordmark">
          mj<span>STUDIO</span>
        </span>
        <span className="dr-topbar__tag">Prototype</span>
        <nav className="dr-tabs" aria-label="Workflow stage switcher">
          <ol>
            {STAGE_TABS.map((tab, index) => {
              const active = tab.id === activeTab;
              return (
                <li key={tab.id}>
                  <button
                    type="button"
                    className={cx("dr-tab", active && "is-active")}
                    aria-current={active ? "step" : undefined}
                    aria-label={`Stage ${index + 1} of ${STAGE_TABS.length}: ${tab.title}`}
                    title={tab.title}
                    onClick={() => onSelect(tab.id)}
                  >
                    <span className="dr-tab__num" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="dr-tab__label">{tab.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
    </header>
  );
}
