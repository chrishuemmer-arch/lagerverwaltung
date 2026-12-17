-- Mindestbestände global machen
-- Entfernt lager_id aus kofferraum_soll, damit Mindestbestände global gelten

-- Zuerst alle bestehenden Mindestbestände löschen (sie werden neu gesetzt)
delete from kofferraum_soll;

-- Lager_id Spalte entfernen
alter table kofferraum_soll drop column lager_id;

-- Primary Key auf artikel_id + typ ändern
alter table kofferraum_soll drop constraint if exists kofferraum_soll_pkey;
alter table kofferraum_soll add primary key (artikel_id, typ);
