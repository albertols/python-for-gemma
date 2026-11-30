@e2e
Feature: My assessment rule on screen

  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: The rule card lists my reports and what each needs
    Given the course has an accepted plan and Year 13 report deadlines
    When I open the scheme of work
    Then the "Assessment rule" card lists "Report 1: Short", "Report 2: Short", "Report 3: Long" and "Report 4: Long" in that order
    And "Report 3: Long" is set to "The mocks count"
    And "Drafted from your rule" lists "Assessment for Report 4" for 13 1, 13 3 and 13 5
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: Saving the rule makes the plan out of date
    Given the course has an accepted plan and Year 13 report deadlines and I accepted the drafts
    When I open the scheme of work
    And I change the latest days before to 8 and save the rule
    Then the rule is saved and the plan is out of date

  Scenario: Not this time, then draft it again
    Given the course has an accepted plan and Year 13 report deadlines and I accepted the drafts
    When I open the scheme of work
    And I press "Not this time" for Report 4
    Then "Drafted from your rule" lists nothing for Report 4 and the plan is out of date
    When I press "Draft it again" for Report 4
    Then "Drafted from your rule" lists "Assessment for Report 4" for 13 1, 13 3 and 13 5

  Scenario: Make it mine
    Given the course has an accepted plan and Year 13 report deadlines
    When I open the scheme of work
    And I press "Make it mine" for Report 4
    Then the scheme lists "Assessment for Report 4" as my assessment, and "Drafted from your rule" lists nothing for Report 4

  Scenario: Deleting the assessment I made mine brings the drafts back
    Given the course has an accepted plan and Year 13 report deadlines
    When I open the scheme of work
    And I press "Make it mine" for Report 4
    And I delete "Assessment for Report 4" on the scheme and save
    Then "Assessment for Report 4" is gone from the scheme, and "Drafted from your rule" lists it for 13 1, 13 3 and 13 5

  Scenario: A group with no position says what is missing
    Given Year 13 report deadlines, and only 13 1 has a position
    When I open the scheme of work
    Then the "Assessment rule" card says "No plan can be made yet" and names 13 3 and 13 5, and "Drafted from your rule" says "Lock the pack and say where each group is to see the drafts."

  Scenario: A draft in the proposal and on the board
    Given the course has an accepted plan and Year 13 report deadlines
    When I press "See what changes" on the board
    Then the proposal lists "Assessment for Report 4: new, Friday 5 March, period 6: 7 days before Report 4 (12 Mar)" for 13 1
    When I accept the proposal
    Then the board on 5 March 2027 shows 13 1's "Assessment for Report 4" with "Assessment (from your rule)"
    When I open "Why is this here?" on it
    Then the open panel on it says "7 days before Report 4 (12 Mar)"
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: Spare lessons say Exam practice
    Given the course has an accepted plan
    Then an unrenamed spare lesson before the revision block shows "Exam practice" and its button still reads "Spare lesson"
