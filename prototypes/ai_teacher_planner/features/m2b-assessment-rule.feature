@engine @e2e @e2e-later
Feature: Assessments drafted from my rule

  # M2b. The engine steps run in packages/domain (assessment-rule.steps.test.ts)
  # on ruleWorld. Task 2b.9 writes the browser steps and removes @e2e-later.
  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: A report with no assessment of mine gets one in each group's own lesson
    Given my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March
    When the planner plans
    Then 13 1, 13 3 and 13 5 each get "Assessment for Report 4" in their latest lesson 7 to 14 days before 12 March
    And 13 3's says "8 days before Report 4 (12 Mar)"

  Scenario: Not this time
    Given my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March
    When I choose "Not this time" for Report 4
    Then nothing is drafted for Report 4 in any group

  Scenario: Make it mine
    Given my Year 13 reports and rule, and no assessment of mine between 23 February and 12 March
    When I make the Report 4 draft mine
    Then my assessment for Report 4 is in the same three lessons and nothing is drafted beside it
