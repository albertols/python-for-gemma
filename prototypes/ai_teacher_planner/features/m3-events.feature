@e2e
Feature: Calendar events with a plan

  # Spec sections 10.2 and 10.13. With a plan, confirming a calendar event is a
  # change she previews first, as "A lesson was lost" is (m3-lost-lesson); with
  # no plan it saves at once (m1b-events). Seed state "m2-planned", today fixed
  # at Friday 20 November 2026: in the Year 13 mock week (11 to 15 January 2027)
  # the IAL plan holds only spare lessons, so the preview hits no lesson and
  # each group has 3 fewer spare lessons. The fake AI answers for the Year 12
  # "Geography trip", the one event marked not sure that it has a reason for.
  Scenario: Confirming with a plan shows a preview first
    Given the course has an accepted plan
    When I confirm that "Mock exams" cancels my Year 13 lessons, with a plan
    Then I see a preview for the IAL plan only, which says each group has 3 fewer spare lessons
    And the Year 13 lessons in the mock week are not cancelled yet
    And the page has no serious accessibility violations
    When I choose "Record and apply" in the preview
    Then the Year 13 lessons that week show as cancelled with the reason "Mock exams"

  Scenario: An AI suggestion is marked and still needs me
    When I ask Claude about the events marked not sure
    Then "Geography trip" shows a suggestion with the AI badge and a reason
    And it is still listed as unconfirmed
    And the page has no serious accessibility violations

  Scenario: The events list with a suggestion is accessible in the light theme
    Given I asked Claude about the events marked not sure
    When I switch to the light theme and reload
    Then the theme is light
    And the page has no serious accessibility violations
