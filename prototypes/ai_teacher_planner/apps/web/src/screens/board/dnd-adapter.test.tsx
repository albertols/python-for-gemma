import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "..");
const ADAPTER = "screens/board/dnd-adapter.tsx";

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(join(dir, entry.name))
      : /\.(ts|tsx)$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );
}

describe("the drag library stays behind one adapter", () => {
  it("the adapter file exists and is the one that imports @dnd-kit", () => {
    const adapter = readFileSync(join(SRC, ADAPTER), "utf8");
    expect(adapter).toMatch(/from "@dnd-kit\//);
  });

  it("no other file under apps/web/src imports from @dnd-kit", () => {
    const offenders = filesUnder(SRC)
      .map((file) => relative(SRC, file))
      .filter(
        (file) => file !== ADAPTER && !file.endsWith("dnd-adapter.test.tsx"),
      )
      .filter((file) => /@dnd-kit/.test(readFileSync(join(SRC, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});
