import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { PlannerNotRunning } from "../api/client.ts";
import { useConfig } from "../api/queries.ts";
import { cn } from "../lib/utils.ts";
import { SETUP_SECTIONS, setupPath } from "../screens/setup/SetupSections.tsx";
import { currentTheme, setTheme } from "../theme/theme.ts";
import { ActivityDrawer } from "./ActivityDrawer.tsx";
import { JobChip } from "./JobChip.tsx";
import { Legend } from "./Legend.tsx";
import { Button } from "./ui/button.tsx";
import { ErrorState } from "./ui/states.tsx";

const NAV = [
  { to: "/", label: "Today", end: true },
  { to: "/board", label: "Board", end: false },
  { to: "/scheme", label: "Scheme of work", end: false },
  { to: "/parity", label: "Parity", end: false },
  { to: "/coverage", label: "Coverage", end: false },
  { to: "/assessments", label: "Assessments", end: false },
  { to: "/hl", label: "HL helper", end: false },
  { to: "/audit", label: "Slot audit", end: false },
  { to: "/setup", label: "Setup", end: true },
  { to: "/setup/courses", label: "Curriculum", end: false },
];

/** Setup stays current on its sections, but not on the curriculum pages beneath it. */
const SETUP_PAGES = new Set([
  setupPath(),
  ...SETUP_SECTIONS.map((s) => setupPath(s.slug)),
]);
const linkClass = (isActive: boolean) =>
  cn(
    "rounded-md px-3 py-2 text-sm font-medium",
    isActive
      ? "bg-muted text-foreground"
      : "text-muted-foreground hover:bg-muted",
  );

function ThemeToggle() {
  const [theme, setLocal] = useState(currentTheme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Button
      type="button"
      onClick={() => {
        setTheme(next);
        setLocal(next);
      }}
    >
      Switch to {next} theme
    </Button>
  );
}

/** The frame of every screen: skip link, one nav, one main. */
export function AppShell() {
  const config = useConfig();
  const { pathname } = useLocation();
  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        Skip to the page
      </a>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3">
        <p className="text-lg font-semibold">AI Teacher Planner</p>
        <nav aria-label="Main" className="flex flex-wrap gap-1">
          {NAV.map((item) => {
            if (item.to === setupPath()) {
              const here = SETUP_PAGES.has(pathname.replace(/\/+$/, "") || "/");
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={here ? "page" : undefined}
                  className={linkClass(here)}
                >
                  {item.label}
                </Link>
              );
            }
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => linkClass(isActive)}
              >
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <JobChip />
          <ActivityDrawer />
          <Legend />
          <ThemeToggle />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-8">
        {config.error instanceof PlannerNotRunning ? (
          <ErrorState
            title="The planner is not running"
            message="The page cannot reach the planner on this computer."
          >
            <p className="mt-2">
              Start it in a terminal with{" "}
              <code className="rounded bg-muted px-1.5 py-0.5">pnpm start</code>
              , then reload this page.
            </p>
          </ErrorState>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  );
}
