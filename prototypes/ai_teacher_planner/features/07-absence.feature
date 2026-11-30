@engine @e2e @e2e-later
Feature: Story 2, absence

  # Spec section 17, scenario 7 (Gemma's own story, template Part 10). The engine
  # steps run in packages/domain (absence.steps.test.ts), in paceWorld with the
  # absence from Tuesday 17 to Thursday 19 November 2026. Every Tuesday-to-Thursday
  # absence touches all three Year 13 groups, so the steps mark 13 1's lesson on
  # 18 November "Lesson lost": the other two groups had cover. Task 3.7 writes the
  # browser steps and removes @e2e-later.
  Scenario: I enter an absence and see what it does before anything is saved
    Given I was absent Tuesday to Thursday and two groups had cover
    When I enter the absence
    Then I see a preview with the three cover choices
    And which topics are affected
    And how many teacher-led lessons each group loses
    And options to realign

  Scenario: I record the absence and decide later
    Given I was absent Tuesday to Thursday and two groups had cover
    When I record the absence and decide later
    Then the affected lessons are marked stranded
    And nothing else moves
