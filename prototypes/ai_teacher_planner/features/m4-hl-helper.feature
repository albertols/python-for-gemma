@e2e
Feature: HL helper

  # Task 4.6, spec section 10.10: "What can I teach IB H next?" answered on one
  # screen (/hl/{courseId}). The "m4-ib" seed: core k1, k2, k3 for IB S; HL h1
  # (needs k2), h2, p3 "Paper 3 preparation" and h3 "Exam skills" for IB H;
  # IB S at k1#1 and IB H at h1#1 on Friday 20 November 2026 (today in the
  # browser tests), and a first plan accepted that day. IB S finishes k2 on
  # 9 December, so h1 unlocks on Monday 14 December. The next fortnight starts
  # on 30 November: 4 IB H lessons (Paper 3 preparation), 6 lessons ready.
  # Task H.2 (the M4 gate's feedback): one status line, one "Next fortnight" of
  # lesson cards (a double of one topic is one card, so the seed has two), and a
  # "Coming up" timeline. 30 Nov and 7 Dec are IB H doubles on Mondays.
  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: What can I teach IB H next
    Given the IB course has an accepted plan
    When I open the HL helper
    Then I see the runway for the next fortnight in one line
    And I see the fortnight as lesson cards with a topic, its progress and a reason
    And I see the other topics that are ready now
    And Coming up lists h1 with the day it unlocks and what it waits for
    And I see one quiet line, not empty headings
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: Changing a lesson in the next fortnight is a preview
    Given the IB course has an accepted plan
    When I open the HL helper
    And I choose Exam skills in Change for the lesson on Monday 30 November
    Then I see a preview of the change before it is applied
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
    When I apply the preview
    Then the IB H double on Monday 30 November is Exam skills in both periods and says it is her choice
    And the page has no serious accessibility violations in either theme

  Scenario: A choice can be taken back
    Given the IB course has an accepted plan
    When I open the HL helper
    And I choose Exam skills in Change for the lesson on Monday 30 November
    And I apply the preview
    And I take back my choice for Monday 30 November
    Then I see a preview of the change before it is applied
    When I apply the preview
    Then the IB H lesson on Monday 30 November is Paper 3 preparation again, with no choice shown
    And the page has no serious accessibility violations in either theme

  Scenario: Setting a finish date is a preview of a deadline
    Given the IB course has an accepted plan
    When I open the HL helper
    And I ask to finish h1 by Friday 11 December 2026
    Then the preview says h1 is planned after that date
    When I apply the preview
    Then h1 shows it is to finish by Friday 11 December
    And the page has no serious accessibility violations in either theme

  Scenario: The keyboard reaches every Change and Set a finish date
    Given the IB course has an accepted plan
    When I open the HL helper
    Then Tab reaches every Change and Set a finish date button with a visible focus
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: A phone-width screen has no sideways scroll
    Given the IB course has an accepted plan
    When I open the HL helper on a phone
    Then the page does not scroll sideways
    And the lesson cards are stacked in one column
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: A short runway and lessons with nothing ready
    Given the IB course has an accepted plan and Paper 3 preparation is taken out of the scheme
    When I open the HL helper
    Then the runway says only 2 lessons are ready for 4 slots
    And the IB H lesson on Monday 7 December says nothing is ready to teach
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: No plan yet
    Given the IB course has a scheme but no plan
    When I open the HL helper list
    Then the IB course says it has no plan yet
    And the page has no serious accessibility violations
    When I open the HL helper for the IB course from its address
    Then I am told to make a plan first, with a link to Scheme of work
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: The first IB plan is made on Scheme of work and the helper shows the fortnight
    Given the IB course has a scheme and positions but no plan
    When I open the HL helper for the IB course from its address
    And I follow the link to Scheme of work
    And I make the plan from the scheme of work
    And I accept the proposal
    And I open the HL helper for the IB course from its address
    Then the HL helper shows the next fortnight
    And the page has no serious accessibility violations in either theme

  Scenario: Parity for IB has nothing to compare
    Given the IB course has an accepted plan
    When I open parity for the IB course
    Then I am told IB S and IB H are different tracks
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: The course list is accessible in the light theme
    Given the IB course has an accepted plan
    When I open the HL helper list
    Then the IB course has a link to its HL helper
    And the page has no serious accessibility violations in the light theme
