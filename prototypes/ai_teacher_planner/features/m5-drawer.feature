@e2e
Feature: Lesson drawer

  # Spec section 10.10, M5 Task 5.6. Every scenario starts from the accepted IAL
  # plan (seed state "m2-planned"), today Friday 20 November 2026, so the freeze
  # horizon runs to Monday 23 November. 13 1 has Prices 1 of 2 on Monday 30
  # November (period 5). 13 3 has a spare lesson on Thursday 26 November
  # (period 4), before the assessment of 27 November, which 13 3 sits on 1
  # December: 13 3 has 9 lessons before it and the tightest groups have 8, and
  # its scheme carries on after the spare lesson. A card's title opens its
  # drawer; a spare lesson's drawer opens from its menu ("Open the lesson").
  Scenario: Why is this here
    When I open a spare lesson and choose "Why is this here?"
    Then I see how many lessons this group has before the assessment and how many the tightest group has

  Scenario: The drawer shows the specification points
    When I open a teaching lesson
    Then I see its specification points with their codes

  Scenario: The drawer is usable by keyboard and accessible
    When I open a lesson with Enter and close it with Escape
    Then focus is back on the lesson
    And the page has no serious accessibility violations
