@e2e
Feature: A lesson was lost

  # Spec sections 10.7 and 10.8. Every scenario starts from the accepted IAL plan
  # (seed state "m2-planned"), with today fixed at Friday 20 November 2026, so the
  # dates are in the following week. The dialog opens from "Lessons were cancelled"
  # on Today. In m2-planned the absence from 24 to 26 November covers six Year 13
  # lessons: five of them are lessons and one holds a spare lesson, which never
  # needs a decision. Reopened from the banner, keeping every lesson as cover
  # work (the default) is itself a proposal: accepting it settles all five.
  Scenario: A closure is previewed before anything changes
    When I record that Year 13 lessons were cancelled on 26 November 2026 for "Trip"
    Then I see which lessons are hit, listed first
    And the board has not changed yet
    And the page has no serious accessibility violations
    When I choose "Record and apply"
    Then the cancelled lessons show "Trip" on the board

  Scenario: Deciding later leaves the lessons stranded
    When I record an absence from 24 to 26 November 2026 and choose "Record, decide later"
    Then five Year 13 lessons are marked "Needs a decision"
    And no other lesson has moved
    And the page has no serious accessibility violations

  Scenario: Cancel stores nothing
    When I preview a closure and choose "Cancel"
    Then the board shows no cancelled lesson on 26 November 2026

  Scenario: The banner reopens the choices, and undo brings them back
    Given I recorded an absence from 24 to 26 November 2026 and decided later
    When I open the choices from the banner on the board
    Then I see the five lessons with their cover choices
    And the page has no serious accessibility violations
    When I keep every lesson as cover work and choose "Record and apply"
    Then no lesson is marked "Needs a decision"
    When I undo it
    Then five Year 13 lessons are marked "Needs a decision"

  Scenario: A lesson on the board opens the dialog for its own group and day
    When I open the menu of 13 3's lesson on Thursday 26 November on the board and choose "A lesson was lost…"
    Then the dialog is filled in for 13 3, period 3, on 26 November 2026
    And the page has no serious accessibility violations

  Scenario: Closing the dialog puts the focus back on the lesson
    When I open 13 3's lesson menu on Thursday 26 November with the keyboard and choose "A lesson was lost…"
    And I press Escape
    Then the focus is back on 13 3's lesson menu
    When I open 13 3's lesson menu on Thursday 26 November with the keyboard and choose "A lesson was lost…"
    And I choose "Cancel" once the preview is there
    Then the focus is back on 13 3's lesson menu

  Scenario: The dialog is usable by keyboard and accessible
    When I open the dialog with the keyboard and enter an absence from 24 to 26 November 2026
    Then the page has no serious accessibility violations
