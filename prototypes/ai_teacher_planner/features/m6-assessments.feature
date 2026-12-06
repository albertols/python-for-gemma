@e2e
Feature: Assessments and reports

  # Spec section 10.11, M6 Task 6.6. The Assessments screen (/assessments) has a
  # row for each week and a column for each group. Today is fixed at Friday
  # 20 November 2026. "m6-coverage": a-ch2 (the 20 mark test) is the
  # department's Friday 13 November, 13 1 sat it and 13 5 is assumed to have; 13 3's
  # lesson for it is Tuesday 17 November. a-ch3 (the 12 mark question) is Friday
  # 11 December for 13 1 and 13 5 and Tuesday 15 December for 13 3. Only the
  # Year 13 course has a plan; the IB and IGCSE columns say so.
  Scenario: Every group's assessments on one screen
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then I see a column for each of my six groups and a row for each week
    And each Year 13 group shows its 12 mark question in its own week
    And 13 3 shows the 20 mark test on its own day with the department's date beside it
    And each assessment says its length with extra time

  Scenario: Warnings are sentences
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then I see the warning "13 1 has no assessments in term 2; you need 2"
    And the warning links to the scheme
    And the screen says the groups of a course with no plan have no warnings

  Scenario: Report deadlines and parents' evenings
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then I see the Year 11 long report's three dates
    And I see the Year 13 parents' evening on 26 November 2026 before the dates further away

  Scenario: A mock or an official exam week is marked
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then the week of 31 May shows the official exam for each Year 13 group

  Scenario: Saying a group sat an assessment
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then 13 5's 20 mark test is assumed sat
    When I tick Sat for 13 5's 20 mark test with the keyboard
    Then 13 5's 20 mark test is sat and I am told it was saved
    And an assessment that has not happened yet has no Sat box
    And the answer is still there when I open the screen again

  Scenario: The screen is accessible
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    Then the page has no serious accessibility violations
    And the assessments page has no serious accessibility violations in the light theme

  Scenario: The two screens link to each other
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open the assessments screen
    And I follow the link to coverage
    Then I am on the coverage courses page
