@engine @e2e @e2e-later
Feature: The worked example

  # Spec section 17, scenario 6. The engine steps run in packages/domain
  # (worked-example.steps.test.ts): shortWorld, where a1 is on 26 November 2026
  # and 13 3 has no spare lesson before it, and paceWorld, where 13 3 has one.
  # 13 3 loses its lesson on 17 November, period 5. The catch-up option step is
  # pending until Task 3.5 builds catchUpOptions. Task 3.9 writes the browser
  # steps (seed m3-short) and removes @e2e-later.
  Scenario: A group with no spare lesson loses a lesson and is one short
    Given the three groups are planned to finish a topic before a dated assessment
    And 13 3 has no spare lesson in that window
    When 13 3 loses a lesson to a closure
    And I open the parity tracker
    Then 13 3 shows as one lesson short before that assessment
    And I am offered at least one catch-up option

  Scenario: With a spare lesson in the window, the spare lesson is lost instead
    Given the three groups are planned to finish a topic before a dated assessment
    And 13 3 has a spare lesson in that window
    When 13 3 loses a lesson to a closure
    And I open the parity tracker
    Then the spare lesson is lost and nobody is short before that assessment
