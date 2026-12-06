@e2e
Feature: Weekly check-in

  # Today is fixed at Friday 20 November 2026 and the plan was accepted on
  # 26 October, so three weeks are waiting: 26 Oct, 9 Nov and 16 Nov.

  Scenario: One click confirms a group's week
    Given last week's lessons have not been confirmed
    When I confirm last week for 13 1
    Then the check-in says "Confirmed 13 1 for the week of Monday 16 November." with the focus on it
    And 13 1 no longer appears in the check-in for that week
    And 13 1's lessons for that week are shown as taught on the board
    And 13 3's lessons for that week are still only assumed

  Scenario: A skipped lesson offers a new plan
    Given last week's lessons have not been confirmed
    When I mark one of 13 3's lessons as skipped with the note "Fire drill"
    Then I see that the plan is out of date and can preview the change
    And the note was saved with the answer
    And the preview labels the skipped lesson as a correction

  Scenario: Not finished and half done are two answers of their own
    Given last week's lessons have not been confirmed
    When I answer one of 13 3's lessons with "Not finished: teach it again"
    Then the answer was written as "skipped"
    When I answer one of 13 1's lessons with "Half done: carry on next lesson"
    Then the answer was written as "half"
    And the page has no serious accessibility violations
    When I switch to the light theme and reload
    Then the theme is light
    And the page has no serious accessibility violations

  Scenario: Three weeks away
    Given three weeks of lessons are waiting and only the oldest is open
    Then the check-in shows the oldest week and one button for the 2 others
    When I show the other waiting weeks
    Then the check-in shows three weeks, oldest first
    And every waiting lesson is listed under its own week
    And Today still shows today's lessons above it

  Scenario: Answering the oldest week opens the next
    Given three weeks of lessons are waiting and only the oldest is open
    When I confirm every group in the oldest week
    Then the next week is open and one button holds the last

  Scenario: The two halves of a double are told apart
    Given three weeks of lessons have not been confirmed
    Then 13 3's double on 12 November has two buttons with different names
    When I mark the later half of that double as skipped
    Then the answer is written for the later lesson only

  Scenario: A refused save keeps what I typed
    Given three weeks of lessons have not been confirmed
    When I open the form for 13 1's first lesson and type the note "Fire drill"
    And the planner refuses the next save
    And I save the answer
    Then I am told it was refused and the form still holds my note

  Scenario: Everything confirmed leaves one line
    Given three weeks of lessons have not been confirmed
    When I confirm every group in every week
    Then the check-in says "Nothing to confirm: every past lesson has an answer."

  Scenario: The check-in is accessible
    Given three weeks of lessons have not been confirmed
    When I open the form for a lesson that did not go as planned
    Then the page has no serious accessibility violations
    When I switch to the light theme and reload
    And I open the form for a lesson that did not go as planned
    Then the page has no serious accessibility violations

  # M6, Task 6.4: a-ch2 ("20 mark") is dated 13 November, so by Friday
  # 20 November each Year 13 group's sitting has passed with no answer.
  Scenario: A past assessment is answered Sat or Not sat, in both themes
    Given her assessment's day has passed and nobody has said whether it was sat
    Then the check-in asks "20 mark: did this assessment happen?" for 13 1 with only "Sat" and "Not sat"
    And the page has no serious accessibility violations
    When I answer "Sat" for 13 1's assessment
    Then the check-in says "13 1, 20 mark, Friday 13 November, period 6: saved as sat." with the focus on it
    And the planner has 13 1's assessment as sat
    When I switch to the light theme and reload
    And I show the other waiting weeks
    Then the check-in asks "20 mark: did this assessment happen?" for 13 5 with only "Sat" and "Not sat"
    And the page has no serious accessibility violations
