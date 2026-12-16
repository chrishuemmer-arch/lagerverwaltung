-- Ort-Typ "versendet" hinzufügen
-- Entfernt den CHECK-Constraint und fügt den neuen Typ hinzu

alter table orte drop constraint if exists ort_typ_check;
alter table orte add constraint ort_typ_check check (typ in ('lager', 'kofferraum', 'versendet'));
