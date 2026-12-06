Feature: Undo says what it takes back, asks first, and can be redone

  # M6b Task R.1 (6 Dec 2026): she pressed Undo by accident on the Board, and
  # saw two identical "Undo last change" buttons: one per course (IAL, IGCSE),
  # with the course only in a screen-reader span. Each button now names its
  # course, asks in an in-page dialog first, and an undo can be redone until a
  # newer plan is accepted. M6b R.4: Redo is offered only straight after an
  # undo made with the button (stored on the plan, plans.redo_id), so an old
  # undone change is never offered. The API side (redo, its refusals) is in
  # apps/api/src/usecases/undo-plan.test.ts; the browser steps are in
  # e2e/steps/undo-redo.steps.ts.
  @e2e
  Scenario: Undo names its course, asks first, and can be redone
    Given both courses have a re-plan I can undo
    Then each course's undo button says which course it is for
    When I press undo for the IAL course
    Then a dialog asks what undo takes back, for which course, and what the plan goes back to
    And the undo dialog has no serious accessibility violations in either theme
    When I press Escape in the undo dialog
    Then nothing was undone and the focus is back on the IAL undo button
    When I press undo for the IAL course and choose "Undo"
    Then the board says what was undone, and a Redo for the IAL course shows beside the IGCSE undo
    And the page has no serious accessibility violations
    When I press Redo for the IAL course
    Then the IAL plan is back on its re-plan and its Redo is gone
