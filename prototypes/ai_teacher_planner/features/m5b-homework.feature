@e2e
Feature: Homework reminders

  # M5b Task B.4, from Gemma's board feedback of 4 and 5 December 2026: "An
  # option to add the HW and then this appears as a reminder to check at the
  # beginning of the next lesson or when it is due, as this is often something
  # I forget to do." From a lesson's menu or drawer she adds what the homework
  # is and when it is due (by default the group's next lesson). Today shows
  # "Check homework: …" on the due day, the lesson she checks it in shows it at
  # the top of its card, and "Checked" takes it away ("Not checked yet" undoes
  # it). It is a note she saves, not a plan change. It is not "Replace this
  # lesson with homework", which takes a lesson out of class.
  # State "m2-planned", today Friday 20 November 2026. 13 1 has Markets 1 of 4
  # on Wednesday 18 November (period 2), Markets 2 of 4 today (period 6) and
  # Markets 3 of 4 on Monday 23 November (period 5); no lesson on Saturday 21.

  Scenario: Homework added after a lesson is checked in the group's next lesson, on Today and on its card
    Given the plan of 20 November with no homework
    When I look at the address "/board?w1=2026-11-16"
    And I open the menu of 13 1's lesson on Wednesday 18 November, period 2
    Then the menu offers "Add homework for after this lesson" and "Replace this lesson with homework"
    When I choose "Add homework for after this lesson" and save "Read pages 40 to 42" due next lesson
    Then the board confirms "Homework saved for 13 1. Due today."
    And 13 1's lesson on Friday 20 November, period 6 shows "Check homework: 13 1, Read pages 40 to 42" at the top
    And no other lesson shows that reminder
    And the reminder does not overlap the lesson menu button, in either theme
    When I go to Today
    Then Today lists "Check homework: 13 1, Read pages 40 to 42"
    And the page has no serious accessibility violations in either theme
    When I choose "Checked" on that reminder on Today
    Then Today no longer lists it and offers "Not checked yet" with the focus on it
    When I choose "Not checked yet" on Today
    Then Today lists "Check homework: 13 1, Read pages 40 to 42"

  Scenario: Due on a day without a lesson with the group: the next day she teaches them; checked from the card, undone in the drawer
    Given the plan of 20 November with no homework
    When I look at the address "/board?w1=2026-11-16"
    And I open the drawer of 13 1's lesson on Friday 20 November, period 6 and choose "Add homework for after this lesson"
    And I save "Finish the case study" due on 2026-11-21
    Then the board confirms "Homework saved for 13 1. Check it on Monday 23 November."
    When I look at the address "/board?w1=2026-11-23"
    Then 13 1's lesson on Monday 23 November, period 5 shows "Check homework: 13 1, Finish the case study" at the top
    And no other lesson shows that reminder
    And the page has no serious accessibility violations in either theme
    When I choose "Checked" on that reminder on the card
    Then no lesson shows that reminder
    When I look at the address "/board?w1=2026-11-16"
    And I open the drawer of 13 1's lesson on Friday 20 November, period 6
    Then the drawer lists "Finish the case study" as set in this lesson and checked
    When I choose "Not checked yet" in the drawer
    Then the drawer lists "Finish the case study" as not checked yet

  Scenario: An Exam practice lesson takes homework, kept by its slot
    Given the plan of 20 November with no homework
    When I look at the address "/board?w1=2026-11-23"
    And I open the menu of 13 3's lesson on Thursday 26 November, period 4
    And I choose "Add homework for after this lesson" and save "Finish the past paper" due next lesson
    Then the reminder "Finish the past paper" is at the top of 13 3's next lesson after Thursday 26 November, and on no other card
