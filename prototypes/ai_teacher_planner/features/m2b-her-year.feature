@engine
Feature: My Year 13 year

  # M2b, her real 2026-27 case. Engine only (assessment-rule.steps.test.ts): the
  # browser tests' fixed today, 20 Nov 2026, is before C26 was sat.
  Scenario: My own assessments cover every report, so nothing is drafted
    Given my Year 13 A level reports on 15 October, 9 December, 23 February and 12 March
    And my rule: a class assessment for Reports 1, 2 and 4, the mocks count for Report 3, 20 marks, exam practice on
    And C26 was sat on 24 November, C35 is planned for 1 March and the mocks cancel 18 to 29 January
    When the planner plans on 30 November 2026
    Then nothing is drafted
    And Report 2 and Report 4 are covered by my own assessments
