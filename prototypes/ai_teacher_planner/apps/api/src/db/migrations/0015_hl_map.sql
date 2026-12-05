-- The HL prerequisite map's lock (M4, Task 4.5). A course with a row has a locked map: while it is
-- locked the map and the scheme refuse any change to a topic's prerequisites. The engine reads
-- `prerequisites` either way. The prerequisites themselves, and who set them
-- (`prerequisitesProvenance`), live in the item JSON in sow_items.
create table hl_map_locks (
  course_id text primary key references courses (id),
  locked_at text not null
);
