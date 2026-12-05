@engine @e2e
Feature: The worked example

  # Spec section 17, scenario 6. The engine steps run in packages/domain
  # (worked-example.steps.test.ts): shortWorld, where a1 is on 26 November 2026
  # and 13 3 has no spare lesson before it, and paceWorld, where 13 3 has one.
  # 13 3 loses its lesson on 17 November, period 5; the catch-up options come
  # from catchUpOptions. The browser steps (e2e/steps/parity.steps.ts) run in
  # seed state "m3-short", today fixed at Friday 20 November 2026: ch3 has 8
  # lessons, so 13 3 has no spare lesson before the ch3 assessment ("12 mark",
  # 11 December) and one before the ch2 test ("20 mark", 27 November). The
  # closure is recorded in the "A lesson was lost" dialog with "Record and
  # apply": 3 December, period 3 in the first scenario, 26 November, period 3
  # in the second.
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
