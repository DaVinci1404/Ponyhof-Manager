-- Serverfunktionen (service_role) brauchen vollen Zugriff auf alle Tabellen; profiles hatte ihn nicht.
-- Außerdem überflüssige Rechte für angemeldete Nutzer auf profiles entfernen (Zugriff nur über Spaltenrechte + RLS).
begin;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
revoke insert, delete, truncate, trigger, references on public.profiles from authenticated;
commit;
