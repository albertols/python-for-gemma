@e2e
Feature: Board views

  # M5 Task 5.5. The board has five views: the fortnight (the default, and the
  # only one with no `view` in the address), a day, a week, a month and a unit.
  # `w1=` (any date) and `groups=` are kept in every view; `course=` belongs to
  # the unit view. Every scenario starts from the accepted IAL plan (seed state
  # "m2-planned"), today Friday 20 November 2026.
  Scenario Outline: Each view opens and is accessible in both themes
    Given the board is open with the accepted plan
    When I switch the board to the <view> view
    Then the address shows view <view>
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the other theme

    Examples:
      | view  |
      | day   |
      | week  |
      | month |
      | unit  |

  Scenario: An old link with only a date still opens the fortnight
    When I open the address "/board?w1=2026-11-16"
    Then the Fortnight view is chosen
    And the board shows two weeks, from Monday 16 November and Monday 23 November

  Scenario: The unit view shows when each group covers a chapter
    When I open the unit view for the Year 13 course
    Then each chapter shows a date range for 13 1, 13 3 and 13 5
    And a chapter that ended before today shows all its lessons as taught, as the board does

  Scenario: The view switch works by keyboard
    Given the board is open with the accepted plan
    Then I can change view with the arrow keys

  Scenario: The class filter follows the view
    When I open the address "/board?view=month&w1=2026-11-20&groups=13+1"
    Then the month shows lessons of 13 1 only
    When I switch the board to the day view
    Then the address keeps "groups=13+1" and "w1=2026-11-20"
    And every lesson on the board is 13 1

  Scenario: The month marks the week labels and greys the days off
    When I open the address "/board?view=month&w1=2026-12-22"
    Then 22 December is marked "W2" and has lessons
    And 23 December is greyed, with no week label and no lessons
    And a day of the month opens that day

  Scenario: The day view moves from day to day
    When I open the address "/board?view=day&w1=2026-11-20"
    Then the day shown is "Friday 20 November 2026"
    When I press the "Next day" button
    Then the day shown is "Monday 23 November 2026"
    And the address shows w1 2026-11-23

  Scenario: A lesson's menu works in the day view
    When I open the address "/board?view=day&w1=2026-11-30&groups=13+1"
    And I focus the first lesson and press M
    Then the "Move to…" dialog opens

  # Task 5.8a, from the gate's keyboard pass.
  Scenario: A lesson's menu stays inside the window at the right edge
    When I open the address "/board?view=day&w1=2026-11-30&groups=13+1"
    And I open the menu of the first lesson
    Then the open panel is inside the window
    And the open panel has no serious accessibility violations in both themes
    When I press Escape
    Then focus is back on the menu button

  Scenario: The spare lesson's details open next to its card, and Escape gives the focus back
    When I open the address "/board?w1=2026-11-23"
    And I open the details of 13 3's spare lesson on Thursday 26 November
    Then the open panel is inside the window
    And the open panel is next to its card
    And the open panel has no serious accessibility violations in both themes
    When I press Escape
    Then focus is back on the "Spare lesson" button

  Scenario: The views fit a phone
    When the screen is 390 pixels wide
    And I open the address "/board?view=day&w1=2026-11-30"
    Then the address shows view day
    And the page does not scroll sideways
    When I switch the board to the week view
    Then the address shows view week
    And the page does not scroll sideways
    When I switch the board to the month view
    Then the address shows view month
    And the page does not scroll sideways
    And the month scrolls inside its own frame
    When I switch the board to the unit view
    Then the address shows view unit
    And the page does not scroll sideways
