@e2e
Feature: Card actions

  # Spec section 10.8, M5 Task 5.4. Every scenario starts from the accepted IAL
  # plan (seed state "m2-planned"), today Friday 20 November 2026, so the freeze
  # horizon runs to Monday 23 November. 13 1 has Markets 4 of 4 on Wednesday 25
  # November (period 2), Prices 1 of 2 on Monday 30 November (period 5), Prices
  # 2 of 2 on Wednesday 2 December and a spare lesson on Friday 4 December
  # (period 6). Each action is a change she previews; the menu is used with the
  # keyboard. In this seed 13 3's later lessons are held by the pace line, so the
  # merge uses 13 1, where the lesson after the pair flows on.
  Scenario: Merge two lessons
    When I merge a 13 1 lesson with the next one and apply the preview
    Then both lessons are shown in one cell and the lessons after them are one slot earlier
    And focus is on the merged lesson

  # A spare lesson's words reserve its slot (ADR-018), so they are a previewed
  # change that moves no lesson, never a save on their own. The card shows her
  # purpose on its face and keeps its "Spare lesson" button.
  Scenario: Give a spare lesson a purpose
    When I set a spare lesson's purpose to "Support activities"
    Then its card shows "Support activities" on its face and keeps its "Spare lesson" button

  Scenario: Unpin from the panel
    Given a pinned lesson
    When I unpin it from the pinned lessons panel and apply the preview
    Then the lesson is back in scheme order

  Scenario: A pin that cannot be honoured is listed with a way to remove it
    Given a pinned lesson whose slot was then cancelled
    Then the panel lists it first with "Remove this pin"
