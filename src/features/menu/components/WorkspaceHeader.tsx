import type { KeyboardEvent, ReactNode } from "react";
import { Lock, RefreshCw } from "lucide-react";

export interface WorkspaceTab<T extends string> {
  id: T;
  label: string;
  locked?: boolean;
}

export interface WorkspaceHeaderProps<T extends string> {
  title: string;
  subtitle: string;
  tabsLabel: string;
  tabs: readonly WorkspaceTab<T>[];
  activeTab: T;
  onSelectTab: (id: T) => void;
  onReload: () => void;
  actions?: ReactNode;
}

/** Title, reload and tab strip shared by the Menú and Menú digital screens. */
export function WorkspaceHeader<T extends string>({
  title,
  subtitle,
  tabsLabel,
  tabs,
  activeTab,
  onSelectTab,
  onReload,
  actions,
}: WorkspaceHeaderProps<T>) {
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number | null = null;
    if (e.key === "ArrowRight") target = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") target = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") target = 0;
    else if (e.key === "End") target = tabs.length - 1;
    if (target === null) return;

    e.preventDefault();
    onSelectTab(tabs[target].id);
    document.getElementById(`menu-tab-${tabs[target].id}`)?.focus();
  };

  return (
    <header className="px-4 sm:px-6 pt-5 pb-0 border-b border-border bg-card/60 backdrop-blur-sm shrink-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-['Space_Grotesk'] tracking-tight text-foreground">
            {title}
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <button
            type="button"
            onClick={onReload}
            className="p-2 rounded-[10px] border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Recargar datos"
            aria-label="Recargar datos"
          >
            <RefreshCw className="size-4" />
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={tabsLabel}
        className="mt-4 flex items-center gap-1 overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab, index) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`menu-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`menu-tabpanel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onKeyDown={(e) => handleKeyDown(e, index)}
              onClick={() => onSelectTab(tab.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-xs sm:text-sm font-['Space_Grotesk'] font-bold border-b-2 transition-colors cursor-pointer bg-transparent shrink-0 ${
                isActive
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {tab.locked && (
                <span
                  className="inline-flex items-center justify-center rounded px-1 py-0.5 bg-primary/10 text-primary"
                  title="Requiere plan superior"
                >
                  <Lock className="size-3" aria-hidden />
                  <span className="sr-only">Bloqueado</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
    </header>
  );
}
