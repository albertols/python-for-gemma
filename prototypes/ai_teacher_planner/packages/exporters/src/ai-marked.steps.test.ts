import { describeFeature, loadFeature } from "@amiceli/vitest-cucumber";
import { featureFile } from "@planner/fixtures";
import ExcelJS from "exceljs";
import { expect } from "vitest";
import type { FortnightExport } from "./model.ts";
import { aiProvenance, lesson } from "./test-data.ts";
import { exportFortnightXlsx } from "./xlsx/fortnight.ts";

const feature = await loadFeature(featureFile("13-ai-marked-reviewed"));
describeFeature(feature, ({ Scenario }) => {
  const unreviewed = (review: "suggested" | "accepted"): FortnightExport => ({
    w1: "2026-11-23",
    w2: null,
    generatedOn: "2026-11-25",
    lessons: [
      lesson({ period: 2, title: "Planned by the engine" }),
      lesson({
        period: 3,
        title: "Drafted by AI",
        provenance: aiProvenance(review),
      }),
    ],
  });
  const open = async (out: { file: Uint8Array }) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.file as unknown as ArrayBuffer);
    return wb.getWorksheet("Week 1") as ExcelJS.Worksheet;
  };
  Scenario(
    "An AI suggestion I have not reviewed is left out of an export, with a warning",
    ({ Given, When, Then, And }) => {
      let data: FortnightExport;
      let out: { file: Uint8Array; warning: string | null };
      Given("a lesson drafted by AI that I have not reviewed", () => {
        data = unreviewed("suggested");
      });
      Then("it is marked as AI that I have not reviewed", () => {
        expect(data.lessons[1]?.provenance.ai?.review).toBe("suggested");
      });
      When("I export the fortnight to Excel", async () => {
        out = await exportFortnightXlsx(data);
      });
      Then("I am warned that 1 AI suggestion was left out", () => {
        expect(out.warning).toBe(
          "1 AI suggestion was left out because you have not reviewed it.",
        );
      });
      And("the lesson is not in the workbook", async () => {
        const ws = await open(out);
        expect(String(ws.getCell("B3").value)).toContain(
          "Planned by the engine",
        );
        expect(ws.getCell("B4").value).toBeNull();
        expect(ws.getCell("A9").value).toBeNull();
      });
    },
  );
  Scenario(
    "Once I have reviewed it, the export names it",
    ({ Given, When, Then, And }) => {
      let data: FortnightExport;
      let out: { file: Uint8Array; warning: string | null };
      Given("a lesson drafted by AI that I have not reviewed", () => {
        data = unreviewed("suggested");
      });
      When("I accept the AI suggestion", () => {
        data = unreviewed("accepted");
      });
      And("I export the fortnight to Excel", async () => {
        out = await exportFortnightXlsx(data);
      });
      Then("there is no warning", () => {
        expect(out.warning).toBeNull();
      });
      And(
        "the workbook's last row names 1 AI item with its review date",
        async () => {
          const ws = await open(out);
          expect(String(ws.getCell("A9").value)).toBe(
            "1 item was drafted by AI and reviewed on 2026-11-24.",
          );
        },
      );
    },
  );
});
