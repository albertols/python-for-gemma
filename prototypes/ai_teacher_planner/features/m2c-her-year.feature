@engine
Feature: My Unit 4 year with extra time

  # M2c, her case with synthetic numbers (spreadWorld). Engine only
  # (packages/domain/src/spread.steps.test.ts).
  Scenario: Spare lessons go to the topics on my list, and my buffer stays
    Given my Unit 4 scheme from Topic 27 to Topic 34, with Assessment 30 on 8 March
    And the plan leaves 14, 10 and 12 spare lessons before revision for 13 1, 13 3 and 13 5
    And my locked list: Topic 28 and Topic 29 first, up to 2 each; Topic 30, 32, 33 and 34 next, 1 each; Topic 27 and 31 last, 1 each
    And a buffer of 2 spare lessons per group
    When the planner plans on 30 November 2026
    Then 8 spare lessons are used for extra time: Topic 28 +2, Topic 29 +2, Topic 30 +1, Topic 32 +1, Topic 33 +1, Topic 34 +1
    And 13 1, 13 3 and 13 5 keep 6, 2 and 4 spare lessons before revision
    And no extra lesson is in the revision weeks

  Scenario: A bigger buffer takes the lowest priority first
    When I raise the buffer to 4
    Then Topic 33 and Topic 34 lose their extra lesson and the others keep theirs
