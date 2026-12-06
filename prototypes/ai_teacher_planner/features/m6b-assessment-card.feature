Feature: An assessment card has a menu

  # M6b Task R.2 (6 Dec 2026): she could not open the options of a 11D lesson
  # that held an assessment. The card now has the lesson menu with "Open the
  # lesson", and the drawer shows the assessment. "Move to…" is never offered
  # for one: the scheme of work sets its place (a dated one its date, an
  # undated one its order), and the drawer says so with a link to its row.
  # The model and component tests are in apps/web/src/screens/board/
  # AssessmentFacts.test.tsx; the browser steps are in e2e/steps/assessment-card.steps.ts.
  @e2e
  Scenario: An assessment card opens its lesson menu and drawer
    Given 11D has an accepted plan beside the Year 13 course
    When I open the board on 30 November 2026
    And I open the menu of 11D's 20 mark test card
    Then the menu offers "Open the lesson" and no "Move to…"
    When I choose "Open the lesson" in the 11D card's menu
    Then the drawer shows the 20 mark test with its date, the department date, marks and minutes with extra time
    And it says the date is set in the scheme of work, with a link to its row
    And the assessment drawer has no serious accessibility violations in either theme
