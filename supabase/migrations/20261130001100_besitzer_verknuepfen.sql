-- Schutz-Trigger: Serverfunktionen (ohne angemeldete Person, z. B. Konto anlegen) dürfen den Besitzer setzen.
-- Vorher wurde die automatische Verknüpfung beim Anlegen eines Kontos stillschweigend zurückgesetzt.
begin;
create or replace function public.protect_horse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then new.owner_id := old.owner_id; end if;
  new.updated_at := now();
  return new;
end $$;
-- Bereits angelegte Konten nachträglich verknüpfen (Name des Besitzers = Name im Profil)
update public.horses h set owner_id = p.id
  from public.profiles p
 where h.owner_id is null and h.owner_name is not null and lower(trim(h.owner_name)) = lower(trim(p.display_name)) and p.active;
commit;
