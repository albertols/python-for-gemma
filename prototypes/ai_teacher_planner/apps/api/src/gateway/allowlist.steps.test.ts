import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile } from "@planner/fixtures";
import { afterAll, expect, test } from "vitest";
import { createResourceGateway, ResourceDenied } from "./resource-gateway.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "allowlist-"));
const studentFile = "ibdp/IA/IA 2026/student1/draft.docx";
fs.mkdirSync(path.dirname(path.join(root, studentFile)), { recursive: true });
fs.writeFileSync(path.join(root, studentFile), "invented");
// Invented files at the IA paths (Task 4.4): the IA task schedule folder is refused like the student
// folders beside it, because any IA folder is denied whatever the allowlist says (ADR-011).
const iaFiles = [
  "ibdp/IA/IA Intro & Tasks/x.docx",
  "ibdp/IA/IAs 2025/x",
  "ibdp/IA/IA 2026/x",
];
for (const f of iaFiles) {
  fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
  fs.writeFileSync(path.join(root, f), "invented");
}
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test("the IA task schedule and both IA student folders are refused", async () => {
  const gateway = createResourceGateway(root);
  for (const f of iaFiles) {
    expect(gateway.isAllowed(f), f).toBe(false);
    expect(await gateway.read(f).catch((e: unknown) => e), f).toBeInstanceOf(
      ResourceDenied,
    );
  }
});

const feature = await loadFeature(featureFile("14-allowlist"));
describeFeature(feature, ({ Scenario }) => {
  Scenario("The allowlist holds", ({ Given, When, Then }) => {
    let asked = "";
    let outcome: unknown;
    Given("a path inside a student-work folder", () => {
      asked = studentFile;
    });
    When("anything asks the gateway for it", async () => {
      outcome = await createResourceGateway(root)
        .read(asked)
        .catch((e: unknown) => e);
    });
    Then("it is refused", () => {
      expect(outcome).toBeInstanceOf(ResourceDenied);
    });
  });
});
