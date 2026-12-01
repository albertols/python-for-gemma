@e2e
Feature: HL helper

  # Task 4.6, spec section 10.10: "What can I teach IB H next?" answered on one
  # screen (/hl/{courseId}). The "m4-ib" seed: core k1, k2, k3 for IB S; HL h1
  # (needs k2), h2, p3 "Paper 3 preparation" and h3 "Exam skills" for IB H;
  # IB S at k1#1 and IB H at h1#1 on Friday 20 November 2026 (today in the
  # browser tests), and a first plan accepted that day. IB S finishes k2 on
  # 9 December, so h1 unlocks on Monday 14 December. The next fortnight starts
  # on 30 November: 4 IB H lessons (Paper 3 preparation), 6 lessons ready.
  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: What can I teach IB H next
    Given the IB course has an accepted plan
    When I open the HL helper
    Then I see the runway for the next fortnight in words
    And I see what is teachable now with a reason for each
    And I see that h1 unlocks on Monday 14 December 2026 after k2 finishes
    And I see the next fortnight's IB H lessons with what else could go there
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: Swapping a lesson in the next fortnight is a preview
    Given the IB course has an accepted plan
    When I open the HL helper
    And I choose another teachable topic for an IB H lesson
    Then I see a preview of the change before it is applied
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
    When I apply the preview
    Then the IB H lesson on Monday 30 November is Exam skills
    And the page has no serious accessibility violations in either theme

  Scenario: Finish by is a preview of a deadline
    Given the IB course has an accepted plan
    When I open the HL helper
    And I ask to finish h1 by Friday 11 December 2026
    Then the preview says h1 is planned after that date
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
    When I apply the preview
    Then h1 shows it is to finish by Friday 11 December
    And the page has no serious accessibility violations in either theme

  Scenario: A short runway and lessons with nothing ready
    Given the IB course has an accepted plan and Paper 3 preparation is taken out of the scheme
    When I open the HL helper
    Then the runway says only 2 lessons are ready for 4 slots
    And the IB H lessons on Monday 7 December say nothing is ready to teach
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: No plan yet
    Given the IB course has a scheme but no plan
    When I open the HL helper list
    Then the IB course says it has no plan yet
    And the page has no serious accessibility violations
    When I open the HL helper for the IB course from its address
    Then I am told to make a plan first
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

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
