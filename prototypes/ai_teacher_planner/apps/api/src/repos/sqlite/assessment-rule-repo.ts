import type { AssessmentRule, ReportChoice } from "@planner/domain";
import type { Database } from "../../db/connection.ts";
import type { AssessmentRuleRepo } from "../ports.ts";

interface RuleRecord {
  course_id: string;
  enabled: number;
  min_days_before: number;
  max_days_before: number;
  usual_marks: number;
  exam_practice: number;
}

export function createAssessmentRuleRepo(db: Database): AssessmentRuleRepo {
  return {
    get(courseId) {
      const r = db
        .prepare("select * from assessment_rules where course_id = ?")
        .get(courseId) as RuleRecord | undefined;
      if (!r) return null;
      const choices: Record<string, ReportChoice> = {};
      const rows = db
        .prepare(
          "select report_key, choice from assessment_rule_choices where course_id = ? order by report_key",
        )
        .all(courseId) as { report_key: string; choice: ReportChoice }[];
      for (const c of rows) choices[c.report_key] = c.choice;
      return {
        courseId: r.course_id,
        enabled: r.enabled === 1,
        minDaysBefore: r.min_days_before,
        maxDaysBefore: r.max_days_before,
        usualMarks: r.usual_marks,
        examPractice: r.exam_practice === 1,
        choices,
      } satisfies AssessmentRule;
    },
    save(rule) {
      db.transaction(() => {
        db.prepare(
          `insert into assessment_rules (course_id, enabled, min_days_before, max_days_before, usual_marks, exam_practice)
           values (?, ?, ?, ?, ?, ?)
           on conflict (course_id) do update set enabled = excluded.enabled,
             min_days_before = excluded.min_days_before, max_days_before = excluded.max_days_before,
             usual_marks = excluded.usual_marks, exam_practice = excluded.exam_practice`,
        ).run(
          rule.courseId,
          rule.enabled ? 1 : 0,
          rule.minDaysBefore,
          rule.maxDaysBefore,
          rule.usualMarks,
          rule.examPractice ? 1 : 0,
        );
        db.prepare(
          "delete from assessment_rule_choices where course_id = ?",
        ).run(rule.courseId);
        const insert = db.prepare(
          "insert into assessment_rule_choices (course_id, report_key, choice) values (?, ?, ?)",
        );
        for (const [key, choice] of Object.entries(rule.choices))
          insert.run(rule.courseId, key, choice);
      })();
    },
    skips(courseId) {
      return (
        db
          .prepare(
            "select report_key from draft_skips where course_id = ? order by report_key",
          )
          .all(courseId) as { report_key: string }[]
      ).map((r) => r.report_key);
    },
    setSkip(courseId, key, skipped, on) {
      if (skipped)
        db.prepare(
          `insert into draft_skips (course_id, report_key, skipped_on) values (?, ?, ?)
           on conflict (course_id, report_key) do nothing`,
        ).run(courseId, key, on);
      else
        db.prepare(
          "delete from draft_skips where course_id = ? and report_key = ?",
        ).run(courseId, key);
    },
  };
}
