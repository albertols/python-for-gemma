@e2e
Feature: Extra time on screen

  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: Claude drafts the list and I lock it
    Given the course has an accepted plan and no extra-time list
    When I open the scheme of work
    And I press "Draft the list" on the "Needs more time" card
    Then the draft lists "C3 · Markets · priority 1 · up to 2 extra lessons" and "C4 · Prices · priority 2 · up to 1 extra lesson" with the AI badge
    And "Invented topic list (source not checked)" is a link
    When I press "Lock the list"
    Then the card shows the locked list and "Spare lessons used for extra time: 1 (C4 +1). Kept as buffer: 2 per group."
    And nothing is held back
    And the plan is out of date
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: I add a chapter of my own and switch the spread off
    Given the course has an accepted plan and no extra-time list
    When I open the scheme of work
    And I add "Supply" with the note "my pick" and lock the list
    Then "C2 · Supply" is listed as mine
    When I clear "Spread extra time" and save
    Then the line says "Extra time is switched off."

  Scenario: A new draft shows above the list I locked
    Given the course has an accepted plan and a locked extra-time list
    When I open the scheme of work
    And I press "Draft again" on the "Needs more time" card
    Then the new draft is shown above the locked list, which still reads "Locked on"

  Scenario: I change a row with the keyboard and stay where I was
    Given the course has an accepted plan and no extra-time list
    When I open the scheme of work
    And I press "Draft the list" on the "Needs more time" card
    And I change the priority of "Markets" to 2 with the keyboard
    Then the priority of "Markets" is still focused and the card says "The draft is saved."

  Scenario: A second change while the first is saving is not lost
    Given the course has an accepted plan and no extra-time list
    When I open the scheme of work
    And I press "Draft the list" on the "Needs more time" card
    And the saving of the draft is slow
    And I change the priority of "Markets" to 3 with the keyboard
    And I change the extra lessons of "Markets" to 1 with the keyboard while it saves
    Then "Markets" shows priority 3 and 1 extra lesson, and the card says "The draft is saved."
    And the stored draft has "Markets" at priority 3 and 1 extra lesson

  Scenario: An extra lesson in the proposal and on the board
    Given the course has an accepted plan and a locked extra-time list
    When I press "See what changes" on the board
    Then the proposal lists "Prices — extra lesson 1 of 1: new" for 13 1, 13 3 and 13 5
    And the proposal holds nothing back
    When I accept the proposal
    Then the board shows 13 1's "Prices" with "3 of 3 · extra"
    When I open "Why is this here?" on the extra lesson
    Then the extra lesson's panel says "Extra lesson: set in most invented past papers; covers four invented points"
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
