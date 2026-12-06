-- Her topic PowerPoints (M5b, Task B.6b): a chapter may take its files from more than one content folder. Her IAL
-- folder has two folders with the same chapter number (one in each of two topic folders); both are suggested and
-- she accepts one or both. The key becomes (course, chapter, folder): one row per folder she linked to a chapter.
-- Every row she has stays as it is. As in 0020, folder_path is read only through ResourceGateway; nothing here is
-- sent to a model or exported.
create table content_folder_links_many (
  course_id text not null,
  chapter_id text not null,     -- a chapter id of the course's locked pack
  folder_path text not null,    -- e.g. 'ial/1. Content/Y13/26 Topic'
  linked_at text not null,      -- the API's clock, ISO
  primary key (course_id, chapter_id, folder_path)
);
insert into content_folder_links_many (course_id, chapter_id, folder_path, linked_at)
  select course_id, chapter_id, folder_path, linked_at from content_folder_links;
drop table content_folder_links;
alter table content_folder_links_many rename to content_folder_links;
