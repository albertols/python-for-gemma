@e2e
Feature: Scheme of work

  Scenario: Totals follow my edits at once
    Given the planner holds a planned scheme of work
    When I change the chapter "Markets" from 4 lessons to 6
    Then the teaching total goes up by 2 for every group without the page reloading
    And the chapter "Markets" shows 2 weeks for 13 1

  Scenario: Importing my planning sheet is a preview
    Given the planner holds a planned scheme of work
    And I have saved 5 lessons for "Supply"
    When I open the import from my planning sheet
    Then no planning sheet is chosen yet and the preview waits for one
    When I choose the planning sheet and ask for a preview
    Then I see that the sheet states 10 but its chapters add up to 13
    And the preview says "Supply" would change
    And the preview says "Assessments kept (no schedule chosen)" and removes no assessment
    And nothing is saved until I accept
    When I accept the import
    Then "Supply" is saved with 4 lessons
    And the assessments "20 mark" and "12 mark" are still in the scheme

  Scenario: A planning file that cannot be read gets one plain sentence
    Given the planner holds a planned scheme of work
    When I import the file "Unreadable Sheet.xlsx"
    Then the import says "That file could not be read as a planning sheet or an assessment schedule."
    And the import shows no preview and offers nothing to accept

  Scenario: A lesson-count suggestion is shown as a difference
    Given the planner holds a planned scheme of work
    When I ask for lesson-count suggestions
    Then one chapter shows "4 → 5" with the AI badge and a reason
    And her number for "Markets" is still 4
    When I accept it
    Then the chapter "Markets" has 5 lessons and a small sparkle

  Scenario: A suggestion can be rejected
    Given the planner holds a planned scheme of work
    When I ask for lesson-count suggestions
    And I reject it
    Then no suggestion is left on the page
    And her number for "Markets" is still 4

  Scenario: The scheme does not fit
    Given the planner holds a planned scheme of work
    When I add 200 lessons to the chapter "Prices"
    Then each group's total shows how many lessons do not fit

  Scenario: A course that runs into next year is not a warning
    Given the planner holds a planned scheme of work
    When I set the course end to 31 May 2099 and save it
    And I add 200 lessons to the chapter "Prices"
    Then each group's total says its lessons continue after this school year, in May 2099, and is not a warning
    And the page has no serious accessibility violations
    When I switch to the light theme and reload
    Then the page has no serious accessibility violations

  Scenario: Reordering by keyboard, and saving what I changed
    Given the planner holds a planned scheme of work
    When I move the chapter "Prices" up with the keyboard
    Then "Prices" comes before the 12 mark assessment
    When I save the scheme
    And I reload the scheme page
    Then "Prices" comes before the 12 mark assessment

  Scenario: Deleting a chapter I just added removes it
    Given the planner holds a planned scheme of work
    When I add a chapter and a project
    And I delete "New chapter"
    Then "New chapter" is not in the scheme and "New project" is
    When I save the scheme
    And I reload the scheme page
    Then "New chapter" is not in the scheme and "New project" is

  Scenario: A new chapter is marked as not linked to the specification
    Given the planner holds a planned scheme of work
    When I add a chapter and a project
    Then the new chapter says it is not linked to the specification
    And the new project does not

  Scenario: I add a revision row after a chapter and a re-import keeps it
    Given the planner holds a planned scheme of work
    When I add a revision row "Mock revision" of 2 lessons after "Markets"
    Then "Mock revision" comes right after "Markets" with 2 lessons
    When I save the scheme
    Then the plan is out of date
    When I open the import from my planning sheet
    And I choose the planning sheet and ask for a preview
    Then the preview says "Mock revision: Kept: added by you"
    And the page has no serious accessibility violations

  Scenario: The add-a-row dialog is accessible and says why it cannot add yet
    Given the planner holds a planned scheme of work
    When I open the add a row dialog after "Markets"
    Then the add a row dialog says "Give the new row a title." and cannot add yet
    When I give the new row the title "Mock revision" and 0 lessons
    Then the add a row dialog says "A revision or project row needs at least 1 lesson." and cannot add yet
    And the page has no serious accessibility violations
    When I close the add a row dialog
    And I switch to the light theme and reload
    And I open the add a row dialog after "Markets"
    Then the page has no serious accessibility violations

  Scenario: Revision weeks are set on the scheme
    Given the planner holds a planned scheme of work
    When I set the revision weeks to 3 and save them
    Then the course keeps 3 revision weeks

  Scenario: The screen is accessible
    Given the planner holds a planned scheme of work
    Then the page has no serious accessibility violations
    When I switch to the light theme and reload
    Then the page has no serious accessibility violations

  Scenario: The IB scheme from the pack, with its unit totals split
    Given the planner holds the IB course with its pack locked and no scheme
    When I build the scheme from the pack and use it
    Then every topic of the IB scheme says its lessons are not set
    And "Invented chapter 6" is taught in "IB H only (HL)" and the others in "IB S and IB H (core)"
    When I give "Unit U1: Markets (IB S and IB H)" 10 lessons and "Unit U1: Markets (IB H only)" 2 lessons and save them
    And I ask to split the unit totals
    And I accept all for "Unit U1: Markets (IB S and IB H)", then for "Unit U1: Markets (IB H only)"
    Then every topic of the IB scheme has a number of lessons
    And "Unit U1: Markets (IB S and IB H)" shows "10 of 10 lessons" in lessons per unit
    And "Unit U1: Markets (IB H only)" shows "2 of 2 lessons" in lessons per unit
    And the totals read "IB S: 10 teaching" and "IB H (HL only): 2 teaching"
    And IB S has no weeks for "Invented chapter 6", and IB H none for "Invented chapter 1"
    And the page has no serious accessibility violations
