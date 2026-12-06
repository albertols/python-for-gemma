@e2e
Feature: What the gate's Chrome pass found

  # M5b Task B.6a. A double-click on a day must not also paint the page's text
  # as selected, and a lesson opened in the week or fortnight grid must show its
  # plan at a readable size. State "m2-planned", today Friday 20 November 2026.

  Scenario: Double-clicking a day opens it and selects no text
    When I open the address "/board?view=week&w1=2026-11-23"
    And I double-click the Wednesday column
    Then the day shown is "Wednesday 25 November 2026"
    And no text on the page is selected

  Scenario: Double-clicking the words of an opened lesson opens its day and selects no text
    When I open the address "/board?view=week&w1=2026-11-23"
    And I click the title of 13 5's "Markets · 3 of 4" on Tuesday 24 November
    And I double-click the words of its opened plan
    Then the day shown is "Tuesday 24 November 2026"
    And no text on the page is selected

  Scenario Outline: A lesson opened in the <view> is readable
    When I open the address "/board?view=<view>&w1=2026-11-23"
    And I click the title of 13 5's "Markets · 3 of 4" on Tuesday 24 November
    Then its opened plan text is at least 13 pixels high
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the other theme

    Examples:
      | view      |
      | week      |
      | fortnight |

  Scenario: An opened lesson on a phone does not scroll the page sideways
    When the screen is 390 pixels wide
    And I open the address "/board?view=week&w1=2026-11-23"
    And I click the title of 13 5's "Markets · 3 of 4" on Tuesday 24 November
    Then its opened plan text is at least 13 pixels high
    And the page does not scroll sideways
