@e2e
Feature: Setup in sections

  # Gemma, 1 Dec 2026: "Setup is too long, split it into sections." /setup is
  # now an overview of five parts, each on its own page with a menu to the
  # others: Calendar, Groups and courses, Lessons that don't run, Official
  # exams, Timetable. The overview's lines come from the same data the
  # sections show. "m2-planned": the IAL pack is locked and every Year 13
  # group has a position; the synthetic calendar leaves six warnings to settle
  # and nine calendar events she has not confirmed.
  Scenario: The overview says what needs her
    Given the course has an accepted plan
    When I open the Setup overview
    Then I see the five parts of Setup in order
    And the overview says what needs me in each part
    And the page has no serious accessibility violations

  Scenario: The overview is accessible in the light theme
    Given the course has an accepted plan
    When I open the Setup overview
    And I switch to the light theme and reload
    Then the theme is light
    And the page has no serious accessibility violations

  Scenario: Each section is one click away and marked as the current page
    When I open the Setup overview
    And I follow "Calendar" from the overview
    Then I am on the "Calendar" section with its cards
    And each link in the Setup sections menu opens its section with its cards

  Scenario: The section menu is reachable by keyboard
    When I open the "Official exams" section of Setup
    Then I can reach the Setup sections menu with the Tab key

  Scenario: A section is accessible in both themes
    When I open the "Lessons that don't run" section of Setup
    Then the page has no serious accessibility violations
    When I switch to the light theme and reload
    Then the theme is light
    And the page has no serious accessibility violations
