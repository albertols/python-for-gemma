@e2e
Feature: A lesson's plan and files where she looks

  # M5b Task B.3, from Gemma's board feedback of 4 and 5 December 2026. A click
  # (or Enter) on a lesson's title opens it in place to show the first lines of
  # her plan and the names of its files; a second click closes it; one is open
  # at a time. "More…" in the open card, and "Open the lesson" in its menu, open
  # the drawer, which now lists her plan and files before "Why is this here?" and
  # the actions. The Day view shows them on every card without opening it.
  # State "m2-planned", today Friday 20 November 2026. 13 1 has Prices 1 of 2 on
  # Monday 30 November (period 5) and Prices 2 of 2 on Monday 7 December. The files are small synthetic ones made by the steps.

  Scenario: A click opens a lesson in place, a second click closes it, and only one is open
    Given 13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan
    When I look at the address "/board?w1=2026-11-30"
    And I click the title of "Prices · 1 of 2"
    Then "Prices · 1 of 2" is open and shows its plan and its 2 files
    When I click the title of "Prices · 2 of 2"
    Then "Prices · 2 of 2" is open and "Prices · 1 of 2" is closed
    When I click the title of "Prices · 2 of 2"
    Then "Prices · 2 of 2" is closed

  Scenario: Enter opens a lesson, More opens the drawer with her plan before the reason and the actions
    Given 13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan
    When I look at the address "/board?w1=2026-11-30"
    And I open "Prices · 1 of 2" with Enter and choose "More…" with Enter
    Then the drawer lists the plan and Materials, then "Why is this here?", then Actions
    When I press Escape
    Then focus is on the title of "Prices · 1 of 2"
    And "Prices · 1 of 2" is open and shows its plan and its 2 files

  Scenario: The menu still opens the drawer
    Given 13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan
    When I look at the address "/board?w1=2026-11-30"
    And I open the drawer of "Prices · 1 of 2" from its menu
    Then the drawer lists the plan and Materials, then "Why is this here?", then Actions

  Scenario: The Day view shows the plan and the files of every lesson without opening it
    Given 13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan
    When I look at the address "/board?view=day&w1=2026-11-30"
    Then "Prices · 1 of 2" shows its plan and its 2 files without being opened
    And the lesson cards ask for the notes once, not once for each card

  Scenario: An open lesson and the Day view are accessible in both themes
    Given 13 1's Prices 1 of 2 has a plan and 2 files, and Prices 2 of 2 has a plan
    When I look at the address "/board?w1=2026-11-30"
    And I click the title of "Prices · 1 of 2"
    Then the page has no serious accessibility violations in either theme
    When I look at the address "/board?view=day&w1=2026-11-30"
    Then the page has no serious accessibility violations in either theme

  Scenario: A long plan and many files stay readable on a phone
    Given 13 1's Prices 1 of 2 has a long plan and 8 files
    When the screen is 390 pixels wide
    And I look at the address "/board?view=day&w1=2026-11-30"
    Then "Prices · 1 of 2" shows only the first lines of its plan and the first files
    And the page does not scroll sideways
    When I choose "Show all" on "Prices · 1 of 2"
    Then "Prices · 1 of 2" shows all of its plan and all 8 files
    And the page does not scroll sideways
    And the page has no serious accessibility violations in either theme
