-- Her topic PowerPoints (M5b, Task B.6): which content folder a chapter's lessons take their files from, for a
-- course whose topic folders are not named by sub-topic code (IAL, IGCSE). One row per chapter; a link wins over
-- the folders matched by code. folder_path is the topic folder (the one holding PP), relative to the resources
-- folder; it is read only through ResourceGateway, which refuses it if it ever leaves the allowlist. The files
-- themselves are never stored, opened (except when she presses Open), sent to a model or exported.
create table content_folder_links (
  course_id text not null,
  chapter_id text not null,     -- a chapter id of the course's locked pack
  folder_path text not null,    -- e.g. 'ial/1. Content/Y13/26 Topic'
  linked_at text not null,      -- the API's clock, ISO
  primary key (course_id, chapter_id)
);
