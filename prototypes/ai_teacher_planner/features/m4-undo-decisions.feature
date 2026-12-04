Feature: Undo takes back the decisions the change stored

  # M4 fixes, Task F.4 (4 Dec 2026): a "Teach instead" pin stayed stored after
  # undo, so the plan read out of date and the next proposal put it back. Undo
  # now puts back the course's decisions the change replaced; facts stay (spec
  # 10.8, ADR-019 amendment). The API side, every kind of decision and an
  # absence, is in apps/api/src/usecases/undo-plan.test.ts; the browser steps
  # are in e2e/steps/undo.steps.ts.
  @e2e
  Scenario: Undo takes back the choice it stored
    Given I accepted a choice that pins a lesson to a slot
    When I undo it
    Then the pin is gone and the plan is up to date
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  @e2e
  Scenario: Undo never loses a choice made after it
    Given I accepted a choice that pins a lesson to a slot
    And I recorded another pin to decide later
    When I undo it
    Then the board says undo would lose the later pin, and nothing was undone
    And the page has no serious accessibility violations
