@e2e
Feature: Coverage screen

  # Spec section 10.11, M6 Task 6.5. The coverage screen (/coverage/{courseId})
  # is for one group at a time: its state on each specification point in words
  # with an icon, on what evidence, and the assessment that covers it. Today is
  # fixed at Friday 20 November 2026. "m6-coverage": the synthetic IAL pack
  # (points 1.1 to 1.5 in unit U1, 2.7 and 2.8 in U2, which is taught in
  # another year; 1.6 is higher-level only) and scheme; 13 1 has declared
  # ch1 to ch4 done and sat a-ch2 (the 20 mark test) on 13 November; 13 3 has
  # 9 lessons delivered: 1.1 and 1.2 taught, 1.3 partly, 1.4 not started.
  Scenario: Coverage is for one group and says on what evidence
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open coverage for the Year 13 course and choose 13 3
    Then each specification point shows a state in words and its evidence
    And the summary says "Taught 2, partly 1, not started 1, not in your scheme 1"
    And the page has no serious accessibility violations

  Scenario: Coverage is never averaged across groups
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open coverage for the Year 13 course and choose 13 1
    Then the summary says "Taught 4, partly 0, not started 0, not in your scheme 1"
    And point 1.1 is assessed at chapter level by "20 mark" and I confirmed it
    And the page has no serious accessibility violations
    And in the light theme the page has no serious accessibility violations
    When I choose 13 3
    Then point 1.1 is assessed at chapter level by "20 mark", assumed

  Scenario: Gaps only
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open coverage for the Year 13 course and choose 13 3
    And I filter to gaps only
    Then I see only points that are not started, partly taught or not in my scheme

  Scenario: Units taught in another year are collapsed
    Given 13 1 has finished the unit and sat the 20 mark test
    When I open coverage for the Year 13 course and choose 13 1
    Then the unit "U2" is collapsed and says "Taught in another year"
    And I can open it with the keyboard to read its points

  Scenario: A draft pack
    Given the course's pack is not locked
    When I open coverage for the Year 13 course from its address
    Then coverage says the pack must be reviewed and locked first
    And the page has no serious accessibility violations
