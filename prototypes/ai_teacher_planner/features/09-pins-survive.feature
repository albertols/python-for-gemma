@engine @e2e
Feature: Pins survive

  # Spec section 17, scenario 9. A move is a slot pin (Task 5.1): the engine
  # steps run in packages/domain (pins.steps.test.ts) on paceWorld, today
  # 9 November: 13 1's c3#1 is moved to Wednesday 25 November, period 2, and
  # accepted; then 13 1's lesson on Wednesday 18 November, period 2 is
  # cancelled and the reflow accepted. The browser steps (e2e/steps/move.steps.ts,
  # today 20 November, so the lesson and the closure are after 23 November) move
  # 13 1's Prices 1 of 2 to Friday 4 December with the keyboard, record a closure
  # on Wednesday 2 December through "A lesson was lost…", and check it stayed.
  Scenario: Pins survive
    Given I moved a lesson to a chosen slot
    When a later closure triggers a reflow
    Then that lesson stays where I put it
