-- Lager-Mindestbestand hinzufügen
-- Erweitert kofferraum_soll um einen Typ (kofferraum/lager)

alter table kofferraum_soll add column typ text not null default 'kofferraum' check (typ in ('kofferraum', 'lager'));

-- Index für schnellere Abfragen
create index on kofferraum_soll (lager_id, typ, artikel_id);
