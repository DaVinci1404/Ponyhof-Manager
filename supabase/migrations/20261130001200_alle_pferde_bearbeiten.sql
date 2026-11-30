-- Alle aktiven Mitglieder dürfen bei jedem Pferd eintragen:
-- Fütterung, Steckbrief, Foto, Stalltage, Kontakte, Gesundheitspass, Training.
-- Besitzer zuweisen, Pferde anlegen und löschen bleibt beim Admin.
begin;

create or replace function public.can_edit_horse(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member()
$$;

drop policy if exists "horses_update" on public.horses;
create policy "horses_update" on public.horses for update using (public.is_member()) with check (public.is_member());

create or replace function public.protect_horse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serverfunktionen (ohne angemeldete Person) dürfen den Besitzer weiter setzen
  if auth.uid() is not null and not public.is_admin() then
    new.owner_id := old.owner_id;
    new.owner_name := old.owner_name;
  end if;
  new.updated_at := now();
  return new;
end $$;

commit;
