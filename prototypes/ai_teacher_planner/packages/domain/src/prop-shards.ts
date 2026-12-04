// Task F.8: a property of N runs is run as PARTS tests of N / PARTS runs each.
// The coverage is the same (every part draws its own inputs), but no single
// test is long enough to hit the 5 s default on a slower CI machine.
// `PLANNER_STRESS` (a run by hand, see revisions.prop.test.ts) keeps one test.
// The engine imports nothing but itself, so a test file passes in vitest's
// `test.each` instead of this file importing it.

const PARTS = process.env.PLANNER_STRESS ? 1 : 3;

/** The fast-check options of one part: the usual number of runs, shared out. */
export const partRuns = (usual: number): { numRuns: number } => ({
  numRuns: Math.ceil(usual / PARTS),
});

interface Each {
  each: (
    cases: number[],
  ) => (name: string, body: () => void, timeout?: number) => void;
}

/** `shardedTest = shardedBy(test)`: then `shardedTest(name, body)` is `test`, once per part. */
export const shardedBy =
  (test: Each) =>
  (name: string, body: () => void, timeout?: number): void =>
    test.each(Array.from({ length: PARTS }, (_, i) => i + 1))(
      `${name} (part %i)`,
      body,
      timeout,
    );
