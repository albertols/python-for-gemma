@engine @e2e @e2e-later
Feature: Pins survive

  # Spec section 17, scenario 9. A move is a slot pin (Task 5.1): the engine
  # steps run in packages/domain (pins.steps.test.ts) on paceWorld, today
  # 9 November: 13 1's c3#1 is moved to Wednesday 25 November, period 2, and
  # accepted; then 13 1's lesson on Wednesday 18 November, period 2 is
  # cancelled and the reflow accepted. Task 5.2 writes the browser steps
  # (today 20 November, so the lesson and the closure are after 23 November)
  # and removes @e2e-later.
  Scenario: Pins survive
    Given I moved a lesson to a chosen slot
    When a later closure triggers a reflow
    Then that lesson stays where I put it
