@e2e
Feature: A lesson was lost

  # Spec sections 10.7 and 10.8. Every scenario starts from the accepted IAL plan
  # (seed state "m2-planned"), with today fixed at Friday 20 November 2026, so the
  # dates are in the following week. The dialog opens from "Lessons were cancelled"
  # on Today. In m2-planned the absence from 24 to 26 November covers six Year 13
  # lessons: five of them are lessons and one holds a spare lesson, which never
  # needs a decision. Reopened from the banner, choices that change nothing the
  # plan is not already waiting for give no proposal ("See what changes" re-plans
  # with them), so that scenario marks 13 1's lesson lost.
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
    When I mark 13 1's lesson "Lesson lost" and choose "Record and apply"
    Then no lesson is marked "Needs a decision"
    When I undo it
    Then five Year 13 lessons are marked "Needs a decision"

  Scenario: The dialog is usable by keyboard and accessible
    When I open the dialog with the keyboard and enter an absence from 24 to 26 November 2026
    Then the page has no serious accessibility violations
