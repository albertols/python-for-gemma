@engine @e2e @e2e-later
Feature: HL prerequisites

  # Spec section 17, scenario 10. The spec places the topic in an IB H slot on
  # 2 December, but IB H has lessons on Mondays only (P1 and P2), so this
  # feature places it on Monday 30 November, the IB H lesson before k2 finishes
  # on Wednesday 9 December.
  # The engine steps run in packages/domain (hl.steps.test.ts); the last step
  # asks teachableAt (Task 4.3) what can go in that slot instead: p3. Task 4.6
  # writes the browser steps (e2e/steps/hl.steps.ts) and removes @e2e-later.
  Scenario: An HL topic placed before its prerequisite finishes is flagged
    Given the HL-only topic h1 needs the core topic k2, which IB S finishes on 9 December
    When I place h1 in the IB H lesson on Monday 30 November
    Then h1 is flagged as needing k2, which finishes on 9 December
    And I am shown what is teachable instead
