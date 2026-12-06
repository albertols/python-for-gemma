import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Waits until no CSS transition is running. Buttons fade their colours
 * (`transition-colors`, 150 ms), so straight after a theme switch they sit
 * between the dark and the light colours, and axe would measure contrast on a
 * mix nobody sees once the page is still. Real users keep the fade.
 * Gives up loudly after 2 s, naming what is still running.
 */
async function settleTransitions(page: Page): Promise<void> {
  await page.evaluate(async (limitMs) => {
    const deadline = performance.now() + limitMs;
    const running = () =>
      document.getAnimations().filter((a) => a instanceof CSSTransition);
    for (let now = running(); now.length > 0; now = running()) {
      const left = deadline - performance.now();
      const timedOut = Symbol("timed out");
      const outcome = await Promise.race([
        // A transition cancelled by a re-render rejects `finished`: it has
        // stopped all the same.
        Promise.all(now.map((a) => a.finished.catch(() => undefined))),
        new Promise((r) => setTimeout(() => r(timedOut), Math.max(0, left))),
      ]);
      if (outcome !== timedOut) continue;
      const still = running();
      if (still.length === 0) return;
      const names = still.slice(0, 5).map((a) => {
        const el = (a.effect as KeyframeEffect | null)?.target;
        const tag = el?.tagName.toLowerCase() ?? "?";
        const cls = el?.classList.length
          ? `.${[...el.classList].slice(0, 3).join(".")}`
          : "";
        return `${tag}${cls} (${a.transitionProperty})`;
      });
      throw new Error(
        `${still.length} CSS transitions still running after ${limitMs} ms, so axe cannot read settled colours: ${names.join(", ")}`,
      );
    }
  }, 2_000);
}

/** Runs axe on the page once its colours have settled; fails on any serious or critical violation. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settleTransitions(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.impact}: ${v.id} (${v.nodes.length} nodes) ${v.help}`);
  expect(serious, serious.join("\n")).toEqual([]);
}
