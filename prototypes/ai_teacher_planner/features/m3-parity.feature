@e2e
Feature: Parity

  # Spec section 10.7. The parity screen (/parity/{courseId}) shows, for the
  # three Year 13 groups of the IAL plan, the slack before each checkpoint in
  # words with an icon, where each group is today, the timetable's jitter and
  # the teacher-led lessons missed; a group that is short gets catch-up options,
  # each previewed before it is applied. Today is fixed at Friday 20 November
  # 2026. "m2-planned": nobody is short. "m3-short": ch3 has 8 lessons, so 13 3
  # has no spare lesson before the ch3 assessment ("12 mark", Friday 11 December)
  # and losing its lesson on 3 December, period 3 leaves it one short (ch3#8).
  # M6 Task 6.2 (spec 10.6): 11D is alone on the IGCSE plan, so it is compared
  # with the department's assessment dates instead. "m6-igcse": the synthetic
  # scheme's two dated assessments stand for the department's dates (Gemma has
  # not given 11D's real ones yet).
  Scenario: Slack before each checkpoint
    Given the course has an accepted plan
    When I open parity for the Year 13 course
    Then each checkpoint shows level, spare or short for 13 1, 13 3 and 13 5 in words
    And I see where each group is today and how far apart the groups normally are
    And the page has no serious accessibility violations

  Scenario: A catch-up option is a preview
    Given 13 3 is one lesson short before an assessment
    When I open the options and preview "Condense two lessons into one"
    Then I see the change for 13 3 only
    And the page has no serious accessibility violations
    When I apply it
    Then 13 3 is level at that checkpoint
    And the page has no serious accessibility violations

  Scenario: A lesson waiting for a decision is never named as next
    Given 13 3's lesson on Tuesday 24 November, period 5 was cancelled and I decided later
    When I open parity for the Year 13 course
    Then 13 3's next lesson is the one the plan made today gives, not the cancelled one
    And the page has no serious accessibility violations

  Scenario: No plan yet
    Given the course has a locked pack and a scheme but no positions
    When I open parity for the Year 13 course from its address
    Then I am told there is no plan to compare yet
    And the page has no serious accessibility violations

  Scenario: The screen is accessible in the light theme
    Given 13 3 is one lesson short before an assessment
    When I switch to the light theme and reload
    Then the theme is light
    And the page has no serious accessibility violations
    When I open the options and preview "Condense two lessons into one"
    Then the page has no serious accessibility violations

  Scenario: 11D is compared with the department's assessment dates
    Given 11D alone follows the IGCSE plan
    When I open parity for the IGCSE course
    Then I read "Compared with the department's assessment dates." and one column headed "11D"
    And each of the department's assessments shows 11D's slack in words
    And the page has no serious accessibility violations
