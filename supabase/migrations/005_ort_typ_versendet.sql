-- Ort-Typ "versendet" hinzufügen
-- Entfernt den CHECK-Constraint und fügt den neuen Typ hinzu

alter table orte drop constraint if exists orte_typ_check;
alter table orte add constraint orte_typ_check check (typ in ('lager', 'kofferraum', 'versendet'));
