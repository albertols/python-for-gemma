@e2e
Feature: Her topic PowerPoints on every lesson of the topic

  # M5b Task B.6, from Gemma's board feedback of 4 December 2026: "Having the
  # PowerPoint linked from the Packs with the planner would be great, so that
  # when a particular topic is being covered, that PowerPoint … can
  # automatically be attached." The planner keeps a read-only index of the
  # presentations in each topic's PP folder under <board>/1. Content, through
  # the ResourceGateway: names only, nothing opened until she presses a file's
  # name, nothing sent to a model or put in an export. An IB topic folder named
  # by its sub-topic code ("4.1 …") is matched to the chapter with that number
  # by itself (tested in the API); an IAL or IGCSE folder is linked to its
  # chapter once in Setup → Groups and courses. Only topic folders whose names
  # start with a number are offered, so a folder named after anyone never is.
  # State "m2-planned", today Friday 20 November 2026. 13 1 has Prices (chapter
  # ch4, "4 Invented chapter 4") 1 of 2 on Monday 30 November. The synthetic
  # resources folder holds "Y13 Content / 30 Prices" with one PowerPoint (and a
  # student-named subfolder below its PP, never listed), "3 Markets" and "5 Firms"
  # (the numbers of chapters 3 and 5, so suggested), and under "Unit 4 Global Business" (the
  # course's unit) two folders with chapter 6's number, both suggested (Task B.6b): "6 Trade"
  # and "C6 Blocs", named with C, its PowerPoint directly in it with no PP folder (a PDF beside
  # it and a student-named subfolder in it, never listed), a folder "Revision ideas"
  # and a "2025 …" folder (neither named by a chapter number) and a "Mock Exams"
  # folder (always denied). A suggestion is linked only when she accepts it.

  Scenario: She links a content folder to a chapter, and its PowerPoint is on every lesson of it
    Given the synthetic plan with her content folder
    When I look at the address "/setup/groups"
    And I link "Y13 Content / 30 Prices" to "4 Invented chapter 4" for "IAL Business Unit 4"
    Then Setup says "4 Invented chapter 4 is linked to Y13 Content / 30 Prices."
    And the content folders of "IAL Business Unit 4" say "1 of 6 chapters has files from your content folder."
    When I look at the address "/board?w1=2026-11-30"
    And I click the title of "Prices · 1 of 2"
    Then the open card of "Prices · 1 of 2" lists "Prices slides.pptx" from your content folder
    When I open the drawer of "Prices · 1 of 2" from its menu
    Then the drawer lists "Prices slides.pptx" from your content folder, apart from the files she attached
    And choosing "Prices slides.pptx" downloads it as a PowerPoint

  Scenario: Only numbered topic folders are offered, never a folder named otherwise, a year, a denied one or a file below PP
    Given the synthetic plan with her content folder
    When I look at the address "/setup/groups"
    Then the content folders offered for "IAL Business Unit 4" are "Y13 Content / 3 Markets; Y13 Content / 30 Prices; Y13 Content / 5 Firms; Y13 Content / Unit 4 Global Business / 6 Trade; Y13 Content / Unit 4 Global Business / C6 Blocs"
    When I link "Y13 Content / 30 Prices" to "4 Invented chapter 4" for "IAL Business Unit 4"
    And I look at the address "/board?view=day&w1=2026-11-30"
    Then no card lists a file from a subfolder of PP

  Scenario: A folder with a chapter's number is suggested, and linked only when she accepts it
    Given the synthetic plan with her content folder
    When I look at the address "/setup/groups"
    Then the content folders of "IAL Business Unit 4" say "4 suggested folders wait for you to accept them."
    When I open "Link a content folder to a chapter" for "IAL Business Unit 4"
    Then "3 Invented chapter 3" shows the suggested folder "Y13 Content / 3 Markets" and nothing is linked yet
    When I accept the suggested folder for "3 Invented chapter 3"
    Then Setup says "3 Invented chapter 3 is linked to Y13 Content / 3 Markets."
    And the content folders of "IAL Business Unit 4" say "1 of 6 chapters has files from your content folder."

  Scenario: She accepts all the suggested folders at once
    Given the synthetic plan with her content folder
    When I look at the address "/setup/groups"
    And I open "Link a content folder to a chapter" for "IAL Business Unit 4"
    And I choose "Accept all 4 suggested folders" for "IAL Business Unit 4"
    Then Setup says "4 suggested folders linked."
    And the content folders of "IAL Business Unit 4" say "3 of 6 chapters have files from your content folder."

  Scenario: Two folders with a chapter's number are both suggested, and she accepts one, then the other
    Given the synthetic plan with her content folder
    When I look at the address "/setup/groups"
    And I open "Link a content folder to a chapter" for "IAL Business Unit 4"
    Then "6 Invented chapter 6" shows the suggested folders "Y13 Content / Unit 4 Global Business / 6 Trade; Y13 Content / Unit 4 Global Business / C6 Blocs"
    When I accept the suggested folder "Y13 Content / Unit 4 Global Business / C6 Blocs" for "6 Invented chapter 6"
    Then Setup says "6 Invented chapter 6 is linked to Y13 Content / Unit 4 Global Business / C6 Blocs."
    And "6 Invented chapter 6" shows the suggested folders "Y13 Content / Unit 4 Global Business / 6 Trade"
    When I accept the suggested folder for "6 Invented chapter 6"
    Then Setup says "6 Invented chapter 6 is linked to Y13 Content / Unit 4 Global Business / 6 Trade and Y13 Content / Unit 4 Global Business / C6 Blocs."
    And "6 Invented chapter 6" shows "2 linked folders" and no suggested folder
    And the content folders of "IAL Business Unit 4" say "1 of 6 chapters has files from your content folder."

  Scenario: The content folders and a lesson's PowerPoint are accessible in both themes
    Given the synthetic plan with her content folder, and "Y13 Content / 30 Prices" linked to chapter ch4
    When I look at the address "/setup/groups"
    And I open "Link a content folder to a chapter" for "IAL Business Unit 4"
    Then the page has no serious accessibility violations in either theme
    When I look at the address "/board?view=day&w1=2026-11-30"
    Then the page has no serious accessibility violations in either theme
