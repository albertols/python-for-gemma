@engine @e2e
Feature: AI is marked and reviewed

  # Spec section 17, scenario 13. The engine steps run in packages/exporters
  # (ai-marked.steps.test.ts); the browser steps are e2e/steps/ai-marked.steps.ts
  # (the fake lesson-count job suggests Markets 4 to 5, and the fortnight of
  # 23 November holds Markets lessons). In the browser, "not in the workbook" means the
  # workbook's AI note names no unreviewed item.
  Scenario: An AI suggestion I have not reviewed is left out of an export, with a warning
    Given a lesson drafted by AI that I have not reviewed
    Then it is marked as AI that I have not reviewed
    When I export the fortnight to Excel
    Then I am warned that 1 AI suggestion was left out
    And the lesson is not in the workbook

  Scenario: Once I have reviewed it, the export names it
    Given a lesson drafted by AI that I have not reviewed
    When I accept the AI suggestion
    And I export the fortnight to Excel
    Then there is no warning
    And the workbook's last row names 1 AI item with its review date
