@engine @e2e
Feature: Re-import

  # Spec section 17, scenario 16, and section 10.13: a re-import compares the last
  # import, the new one and her own layer (her confirmations, corrections and
  # cancellations, which no import rewrites); its slot changes go through reflow
  # as a preview. The engine steps run in packages/domain (reimport.steps.test.ts)
  # with the IAL plan (13 1, 13 3, 13 5), the IB plan (IB S, IB H) and the IGCSE
  # plan (11D), each made from paceWorld's scheme on the synthetic calendar. On
  # Thursday 10 December 2026 the IAL and IB groups have lessons and 11D has none.
  # The browser steps (e2e/steps/events.steps.ts) reset to "m2-planned" (only
  # the IAL plan exists there) and import the calendar from Setup, where the
  # re-import panel shows the same file as "Nothing changed" and the closure as a
  # preview.
  Scenario: Importing the same calendar twice changes nothing
    Given the calendar is imported and every plan is accepted
    When I import the same calendar again
    Then there are no changes and no proposals
    And the head revision of every plan is the same

  Scenario: The school adds a closure
    Given the calendar is imported, every plan is accepted and I confirmed the Year 13 mock week
    When the school adds a closure on 10 December 2026 and I import the calendar again
    Then the change is that 10 December 2026 lost its week label
    And the preview has a proposal for each plan with lessons that day
    And the Year 13 mock week is still confirmed and still cancels
