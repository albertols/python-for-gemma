@e2e
Feature: Moving a lesson

  # Spec section 10.8, M5 Task 5.2. Every scenario starts from the accepted IAL
  # plan (seed state "m2-planned"), today Friday 20 November 2026, so the freeze
  # horizon runs to Monday 23 November. 13 1 has Prices 1 of 2 on Monday 30
  # November (period 5), Prices 2 of 2 on Wednesday 2 December, a whole-lesson
  # assessment on Friday 27 November, and spare lessons from Friday 4 December.
  # Everything is done with the keyboard: M on a lesson opens "Move to…".
  Scenario: Move a lesson with the keyboard only
    When I focus a 13 1 lesson and press M
    And I choose a later lesson slot with the arrow keys and Enter
    Then I see a preview of what else moves
    And the dialog has no serious accessibility violations
    And there is no way to decide later
    When I apply the move
    Then the lesson is in the slot I chose and shows "Pinned by you"
    And focus is on that lesson

  Scenario: A lesson moved to a later fortnight takes the board with it
    When I focus a 13 1 lesson and press M
    And I choose Monday 14 December, period 5, with the arrow keys and Enter
    And I apply the move
    Then the board shows the fortnight holding 14 December
    And focus is on that lesson in its new place

  Scenario: A move that puts lessons out of order says so before it is stored
    When I focus 13 1's Prices 2 of 2 and press M
    And I choose Wednesday 25 November, period 2, with the arrow keys and Enter
    Then the preview names the lessons that come earlier in the scheme but are now taught after it
    And I can still apply it

  # Task 5.8a: moving a lesson later puts the lessons behind it ahead of it.
  Scenario: A move to a later slot says which later lessons are now taught before it
    When I focus 13 5's Markets 3 of 4 and press M
    And I choose Monday 30 November, period 6, with the arrow keys and Enter
    Then the preview says Markets 3 of 4 will be taught after Markets, lesson 4
    And I can still apply it

  Scenario: A slot with an assessment cannot be chosen
    When I open "Move to…" for a 13 1 lesson
    Then the assessment's slot is listed as not allowed, with the reason
    And pressing Enter on it chooses nothing

  Scenario: Today and the next teaching day stay protected
    When I open "Move to…" for a 13 1 lesson
    Then the slots of today and the next teaching day are listed as not allowed, with the reason

  Scenario: A past lesson cannot be moved
    When I open the menu of a lesson from last week
    Then "Move to…" is unavailable and says why
    And pressing M on it says why in the dialog

  Scenario: Cancel leaves the plan as it was
    When I focus a 13 1 lesson and press M
    And I choose a later lesson slot with the arrow keys and Enter
    And I cancel the move
    Then nothing has moved and the focus is back on the lesson

  # Task 5.3. Pointer drag is the second way in: keyboard "Move to…" stays the first.
  # A drop opens the same preview as "Move to…" and applies nothing by itself.
  Scenario: Dragging opens the same preview
    When I drag a 13 1 lesson to a later 13 1 slot
    Then I see the preview and nothing has changed yet
    When I cancel
    Then the lesson is where it was

  Scenario: A lesson cannot be dropped on another group's slot
    When I drag a 13 1 lesson over a 13 3 slot
    Then the slot does not accept it

  Scenario: While dragging, slots that can take the lesson say so in words
    Given I moved a lesson to a chosen slot
    When I pick up another 13 1 lesson and hold it over that slot
    Then slots that can take it say "Can go here" and are outlined
    And the slot under the pointer says why it cannot take it
    And the drag state has no serious accessibility violations in both themes
    When I let go outside the board
    Then no lesson has moved

  Scenario: A past lesson cannot be picked up
    When I try to drag a lesson from last week
    Then nothing is picked up and the card says why
