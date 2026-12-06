@engine @e2e
Feature: Coverage

  # Spec section 17, scenario 11, and section 10.11. The engine steps run in
  # packages/domain (coverage.steps.test.ts) on coverageWorld(): the synthetic
  # scheme planned from 9 November for the three Year 13 groups. Unit u1's
  # chapters are ch1 to ch4; the test a-ch2 covers ch1 and ch2, a-ch3 covers
  # ch3, and nothing covers ch4, which 13 1 finishes on Friday 11 December.
  # Spec point 1.4 (sp4) is ch4's; spec point 1.1 (sp1) is ch1's. Coverage is
  # read on 16 December, for 13 1 alone. The browser steps (Task 6.5) run on
  # the "m6-coverage" seed, today 20 November 2026: 13 1 has declared ch1 to ch4
  # done, so its unit has ended, and it sat a-ch2 on 13 November.
  Scenario: Taught, never assessed
    Given a unit has ended for 13 1
    And one of its spec points has no sat assessment
    Then that point shows "taught, never assessed"
    And a point of the same unit that a sat assessment covers is not flagged
