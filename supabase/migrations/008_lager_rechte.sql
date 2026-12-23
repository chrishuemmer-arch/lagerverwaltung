-- Lager-Mitgliedschaft: Jeder User gehört zu einem "Heimatlager" (profile.lager_id).
-- In fremden Lagern ist nur Einlagern erlaubt (z. B. Retouren nach Martinsried).
-- Ändern (Umlagern, Entnehmen, Korrektur, Notizen, Orte, Plätze) nur im eigenen
-- Lager, als Verantwortlicher oder als Admin.

alter table profile add column if not exists lager_id bigint references lager on delete set null;

-- Darf der aktuelle Nutzer in diesem Lager ändern?
create or replace function darf_lager(p_lager bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select ist_admin()
     or (p_lager is not null and exists (select 1 from profile where id = auth.uid() and lager_id = p_lager))
     or (p_lager is not null and exists (select 1 from lager where id = p_lager and verantwortlich = auth.uid()))
$$;

create or replace function lager_von_ort(p_ort bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select lager_id from orte where id = p_ort
$$;

-- lager: nur Verantwortlicher/Admin darf umbenennen/löschen
drop policy if exists mitglieder on lager;
create policy lesen on lager for select to authenticated using (ist_mitglied());
create policy anlegen on lager for insert to authenticated with check (ist_mitglied());
create policy aendern on lager for update to authenticated
  using (ist_admin() or verantwortlich = auth.uid())
  with check (ist_admin() or verantwortlich = auth.uid());
create policy loeschen on lager for delete to authenticated
  using (ist_admin() or verantwortlich = auth.uid());

-- orte: nur im eigenen Lager anlegen/ändern/löschen
drop policy if exists mitglieder on orte;
create policy lesen on orte for select to authenticated using (ist_mitglied());
create policy schreiben on orte for insert to authenticated with check (darf_lager(lager_id));
create policy aendern on orte for update to authenticated
  using (darf_lager(lager_id)) with check (darf_lager(lager_id));
create policy loeschen on orte for delete to authenticated using (darf_lager(lager_id));

-- plaetze: Rechte über den Ort
drop policy if exists mitglieder on plaetze;
create policy lesen on plaetze for select to authenticated using (ist_mitglied());
create policy schreiben on plaetze for insert to authenticated
  with check (exists (select 1 from orte o where o.id = ort_id and darf_lager(o.lager_id)));
create policy aendern on plaetze for update to authenticated
  using (exists (select 1 from orte o where o.id = ort_id and darf_lager(o.lager_id)))
  with check (exists (select 1 from orte o where o.id = ort_id and darf_lager(o.lager_id)));
create policy loeschen on plaetze for delete to authenticated
  using (exists (select 1 from orte o where o.id = ort_id and darf_lager(o.lager_id)));

-- eintraege: jeder darf einlagern (Insert), ändern/löschen nur im eigenen Lager.
-- Der WITH CHECK beim Update erlaubt das Verschieben in ein fremdes Lager (Retouren),
-- blockiert aber Änderungen an Einträgen, die bereits in fremden Lagern liegen.
drop policy if exists mitglieder on eintraege;
create policy lesen on eintraege for select to authenticated using (ist_mitglied());
create policy einlagern on eintraege for insert to authenticated with check (ist_mitglied());
create policy aendern on eintraege for update to authenticated
  using (darf_lager(lager_von_ort(ort_id)))
  with check (ist_mitglied());
create policy loeschen on eintraege for delete to authenticated
  using (darf_lager(lager_von_ort(ort_id)));

-- kofferraum_soll: globale Mindestbestände, nur Admin
drop policy if exists mitglieder on kofferraum_soll;
create policy lesen on kofferraum_soll for select to authenticated using (ist_mitglied());
create policy schreiben on kofferraum_soll for insert to authenticated with check (ist_admin());
create policy aendern on kofferraum_soll for update to authenticated using (ist_admin()) with check (ist_admin());
create policy loeschen on kofferraum_soll for delete to authenticated using (ist_admin());

-- RPC-Funktionen: Rechte prüfen + Sammel-Update nur im eigenen Lager,
-- damit Einlagern/Umlagern in fremde Lager nicht an RLS scheitert.

create or replace function lager_anlegen(p_name text) returns bigint language plpgsql set search_path = public as $$
declare v_id bigint;
begin
  insert into lager (name, verantwortlich) values (p_name, auth.uid()) returning id into v_id;
  insert into orte (lager_id, name, typ) values (v_id, 'Container', 'lager'), (v_id, 'Kofferraum', 'kofferraum');
  update profile set lager_id = v_id where id = auth.uid() and lager_id is null;
  return v_id;
end $$;

create or replace function einlagern(p_artikel bigint, p_ort bigint, p_menge integer default 1, p_seriennummer text default null,
  p_platz bigint default null, p_projekt bigint default null, p_notiz text default null)
returns bigint language plpgsql set search_path = public as $$
declare
  a artikel;
  sn text := nullif(upper(trim(coalesce(p_seriennummer, ''))), '');
  v_id bigint;
  v_darf boolean;
begin
  select * into a from artikel where id = p_artikel;
  if not found then raise exception 'Artikel nicht gefunden'; end if;
  if a.mit_seriennummer and sn is null then raise exception 'Seriennummer fehlt'; end if;
  if sn is not null then
    if exists (select 1 from eintraege where seriennummer = sn) then
      raise exception 'Seriennummer % ist schon im Bestand', sn;
    end if;
    insert into eintraege (artikel_id, ort_id, platz_id, projekt_id, seriennummer, menge, notiz)
    values (p_artikel, p_ort, p_platz, p_projekt, sn, 1, nullif(p_notiz, '')) returning id into v_id;
  else
    perform pruefe_menge(p_menge);
    -- Zusammenführen mit vorhandenen Einträgen nur im eigenen Lager;
    -- in fremden Lagern wird ein neuer Eintrag angelegt (RLS würde Update verbieten).
    v_darf := darf_lager(lager_von_ort(p_ort));
    v_id := gleicher_eintrag(p_artikel, p_ort, p_platz, p_projekt);
    if v_id is not null and v_darf then
      update eintraege set menge = menge + p_menge, geaendert = now() where id = v_id;
    else
      insert into eintraege (artikel_id, ort_id, platz_id, projekt_id, menge, notiz)
      values (p_artikel, p_ort, p_platz, p_projekt, p_menge, nullif(p_notiz, '')) returning id into v_id;
    end if;
  end if;
  insert into bewegungen (typ, artikel_id, menge, seriennummer, nach_ort_id, nach_platz_id, projekt_id, notiz)
  values ('einlagern', p_artikel, case when sn is null then p_menge else 1 end, sn, p_ort, p_platz, p_projekt, nullif(p_notiz, ''));
  return v_id;
end $$;

create or replace function entnehmen(p_eintrag bigint, p_menge integer, p_notiz text default null)
returns void language plpgsql set search_path = public as $$
declare e eintraege; m integer;
begin
  perform pruefe_menge(p_menge);
  select * into e from eintraege where id = p_eintrag for update;
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
  if not darf_lager(lager_von_ort(e.ort_id)) then
    raise exception 'Keine Berechtigung: dieses Lager gehört nicht dir';
  end if;
  m := least(p_menge, e.menge);
  if m >= e.menge then delete from eintraege where id = e.id;
  else update eintraege set menge = menge - m, geaendert = now() where id = e.id;
  end if;
  insert into bewegungen (typ, artikel_id, menge, seriennummer, von_ort_id, von_platz_id, projekt_id, notiz)
  values ('entnehmen', e.artikel_id, m, e.seriennummer, e.ort_id, e.platz_id, e.projekt_id, nullif(p_notiz, ''));
end $$;

create or replace function umlagern(p_eintrag bigint, p_menge integer, p_ort bigint, p_platz bigint default null,
  p_projekt bigint default null, p_notiz text default null)
returns void language plpgsql set search_path = public as $$
declare e eintraege; m integer; g bigint; v_darf boolean;
begin
  perform pruefe_menge(p_menge);
  select * into e from eintraege where id = p_eintrag for update;
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
  if not darf_lager(lager_von_ort(e.ort_id)) then
    raise exception 'Keine Berechtigung: dieses Lager gehört nicht dir';
  end if;
  m := least(p_menge, e.menge);
  -- Zusammenführen am Ziel nur, wenn das Ziel auch im eigenen Lager liegt
  v_darf := darf_lager(lager_von_ort(p_ort));
  if e.seriennummer is null and v_darf then g := gleicher_eintrag(e.artikel_id, p_ort, p_platz, p_projekt, e.id); end if;
  if e.seriennummer is not null or m >= e.menge then
    if g is not null then
      update eintraege set menge = menge + e.menge, geaendert = now() where id = g;
      delete from eintraege where id = e.id;
    else
      update eintraege set ort_id = p_ort, platz_id = p_platz, projekt_id = p_projekt, geaendert = now() where id = e.id;
    end if;
  else
    update eintraege set menge = menge - m, geaendert = now() where id = e.id;
    if g is not null then
      update eintraege set menge = menge + m, geaendert = now() where id = g;
    else
      insert into eintraege (artikel_id, ort_id, platz_id, projekt_id, menge, notiz)
      values (e.artikel_id, p_ort, p_platz, p_projekt, m, e.notiz);
    end if;
  end if;
  insert into bewegungen (typ, artikel_id, menge, seriennummer, von_ort_id, von_platz_id, nach_ort_id, nach_platz_id, projekt_id, notiz)
  values ('umlagern', e.artikel_id, m, e.seriennummer, e.ort_id, e.platz_id, p_ort, p_platz, p_projekt, nullif(p_notiz, ''));
end $$;
