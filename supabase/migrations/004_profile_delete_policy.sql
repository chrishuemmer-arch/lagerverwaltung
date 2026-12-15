-- DELETE-Policy für profile hinzufügen
-- Ermöglicht Admins, User zu löschen

create policy loeschen on profile for delete to authenticated using (ist_admin());
