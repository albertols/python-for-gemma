import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Waits until no CSS transition is running. Buttons fade their colours
 * (`transition-colors`, 150 ms), so straight after a theme switch they sit
 * between the dark and the light colours, and axe would measure contrast on a
 * mix nobody sees once the page is still. Real users keep the fade.
 */
async function settleTransitions(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (;;) {
      const running = document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition);
      if (running.length === 0) return;
      // A transition cancelled by a re-render rejects `finished`: it has
      // stopped all the same.
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
  });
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
