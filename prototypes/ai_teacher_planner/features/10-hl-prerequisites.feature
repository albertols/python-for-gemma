@engine @e2e
Feature: HL prerequisites

  # Spec section 17, scenario 10. The spec places the topic in an IB H slot on
  # 2 December, but IB H has lessons on Mondays only (P1 and P2), so this
  # feature places it on Monday 30 November, the IB H lesson before k2 finishes
  # on Wednesday 9 December.
  # The engine steps run in packages/domain (hl.steps.test.ts); the last step
  # asks teachableAt (Task 4.3) what can go in that slot instead: p3. The
  # browser steps (e2e/steps/hl.steps.ts, Task 4.6) run on the "m4-ib" seed,
  # which adds h3 "Exam skills": they place h1 in that lesson with a slot pin
  # through the changes API (the HL helper's "Change" offers only what is ready
  # to teach, so a not-ready topic cannot be picked there), apply it, and read
  # the flag and what is ready to teach there instead (Paper 3 preparation,
  # Exam skills).
  Scenario: An HL topic placed before its prerequisite finishes is flagged
    Given the HL-only topic h1 needs the core topic k2, which IB S finishes on 9 December
    When I place h1 in the IB H lesson on Monday 30 November
    Then h1 is flagged as needing k2, which finishes on 9 December
    And I am shown what is teachable instead
