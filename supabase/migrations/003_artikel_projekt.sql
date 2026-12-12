-- Füge projekt_id zur artikel-Tabelle hinzu
-- Ein Artikel gehört immer zu genau einem Projekt (oder keinem)

alter table artikel
  add column projekt_id bigint references projekte on delete set null;

create index on artikel (projekt_id);
