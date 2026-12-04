@e2e
Feature: HL prerequisite map

  # Task 4.5. Which core topics each HL topic needs first: Claude proposes the map, she reviews
  # every suggestion (accept, edit or reject) and locks it. The lock only freezes edits; the plan
  # uses the prerequisites either way. The seed's IB scheme has core k1 to k3 ("Invented chapter
  # 1" to "3") and HL h1 ("Invented chapter 6"), h2 ("Invented HL extension") and p3 ("Paper 3
  # preparation"), none needing anything yet. The fake map: h1 needs k2; h2 and p3 nothing.
  # Every scenario has its own Given: each one starts from fresh data.
  Scenario: Reviewing the proposed map
    Given the IB scheme has no prerequisite map yet and I open the map from Setup
    When I ask for a prerequisite map
    Then each HL topic shows what it needs, a reason, and the AI badge
    When I accept one, edit one and reject one
    Then each shows its own mark, and the rejected topic has no prerequisites
    And the rejected topic is not reviewed yet, so the map cannot be locked
    When I press "Needs nothing first" for the rejected topic
    Then the map can be locked

  Scenario: A topic added after the map must be reviewed before the lock
    Given the IB scheme has no prerequisite map yet and I open the map from Setup
    And every suggestion is reviewed
    And a new HL topic is added to the scheme
    Then the new topic says "Not reviewed yet" and the map cannot be locked
    And the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
    When I reach "Needs nothing first" for the new topic with the keyboard and press Enter
    Then the map can be locked
    And focus is on the new topic and the screen says it was saved
    And the page has no serious accessibility violations

  Scenario: Locking
    Given the IB scheme has no prerequisite map yet and I open the map from Setup
    And every suggestion is reviewed
    When I lock the map
    Then the map is read-only and says when it was locked
    When I ask to unlock the map
    Then I am asked to confirm first, and nothing changes until I do
    And the unlock dialog has no serious accessibility violations
    When I confirm the unlock
    Then the map can be changed again

  Scenario: The screen is accessible in both themes
    Given the IB scheme has no prerequisite map yet and I open the map from Setup
    When I ask for a prerequisite map
    Then the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme

  Scenario: The locked map and its unlock dialog are accessible in the light theme
    Given the IB scheme has no prerequisite map yet and I open the map from Setup
    And every suggestion is reviewed
    When I lock the map
    Then the page has no serious accessibility violations
    And the page has no serious accessibility violations in the light theme
    When I ask to unlock the map
    Then the unlock dialog has no serious accessibility violations
