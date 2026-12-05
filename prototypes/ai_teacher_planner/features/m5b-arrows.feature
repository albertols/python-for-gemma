@e2e
Feature: Arrows between days, weeks, fortnights and months

  # M5b Task B.2, from Gemma's board feedback of 4 and 5 December 2026. Every
  # view has an arrow either side of its date heading (and Alt with the left or
  # right arrow key); a day opens by double-click or Enter on its heading; the
  # date lookup opens that day, and switching view keeps it highlighted.
  # State "m2-planned", today Friday 20 November 2026.
  Scenario: The arrows move the fortnight, and so does Alt with the arrow keys
    When I open the address "/board"
    And I press the "Next fortnight" button
    Then the address shows w1 2026-11-30
    And the date heading says "30 Nov to 13 Dec"
    When I press Alt and the right arrow
    Then the address shows w1 2026-12-14
    And the date heading says "14 Dec to 27 Dec"
    When I press Alt and the left arrow
    Then the address shows w1 2026-11-30
    And the date heading says "30 Nov to 13 Dec"
    When I press the "Previous fortnight" button
    Then the address shows w1 2026-11-16

  Scenario Outline: Each view has an arrow either side of its date
    When I open the address "/board?view=<view>&w1=2026-11-20"
    Then the "<previous>" and "<next>" arrows sit either side of the date heading
    And the "<today>" button is the one way back

    Examples:
      | view  | previous          | next          | today         |
      | day   | Previous day      | Next day      | Today         |
      | week  | Previous week     | Next week     | This week     |
      | month | Previous month    | Next month    | This month    |

  Scenario: The fortnight view has them too
    When I open the address "/board"
    Then the "Previous fortnight" and "Next fortnight" arrows sit either side of the date heading
    And the "This fortnight" button is the one way back

  Scenario: At the start of the year the arrow says why it is stopped
    When I open the address "/board?w1=2026-09-01"
    Then the "Previous fortnight" arrow is stopped and says "Nothing before"
    When I open the address "/board?view=day&w1=2026-09-01"
    Then the "Previous day" arrow is stopped and says "Nothing before"

  Scenario: At the end of the year the next arrow is stopped
    When I open the address "/board?w1=2027-06-28"
    Then the "Next fortnight" arrow is stopped and says "Nothing after"

  Scenario: Double-click a day in the fortnight opens that day
    When I open the address "/board?w1=2026-11-23"
    And I double-click the heading of Wednesday 25 November
    Then the day shown is "Wednesday 25 November 2026"
    And the address shows day 2026-11-25

  Scenario: Double-click an empty part of a day's column opens that day
    When I open the address "/board?view=week&w1=2026-11-23"
    And I double-click an empty cell on 26 November
    Then the day shown is "Thursday 26 November 2026"

  Scenario: Enter on a day's heading opens that day
    When I open the address "/board?view=week&w1=2026-11-23"
    And I focus the heading "Open Tuesday 24 November" and press Enter
    Then the day shown is "Tuesday 24 November 2026"

  Scenario: The date lookup opens that day, and the other views highlight it
    When I open the address "/board"
    And I go to the date 2026-11-25 in the date lookup
    Then the day shown is "Wednesday 25 November 2026"
    And the address shows day 2026-11-25
    When I switch the board to the week view
    Then 25 November is marked "Selected day" and no other day is
    When I switch the board to the fortnight view
    Then 25 November is marked "Selected day" and no other day is
    When I switch the board to the month view
    Then 25 November is marked "Selected day" in the month
    When I reload the board
    Then 25 November is marked "Selected day" in the month
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the other theme

  Scenario: An old link with a date and no day still opens
    When I open the address "/board?view=day&w1=2026-11-20"
    Then the day shown is "Friday 20 November 2026"
    And no day is marked "Selected day"

  Scenario: The arrows and the highlight fit a phone
    When the screen is 390 pixels wide
    And I open the address "/board?view=week&w1=2026-11-25&day=2026-11-25"
    Then 25 November is marked "Selected day" and no other day is
    And the page does not scroll sideways
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the other theme
