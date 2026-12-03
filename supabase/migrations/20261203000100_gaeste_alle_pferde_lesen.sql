-- Gäste sehen für den Notfall alle Pferde: Steckbrief, Fütterung, "Das solltest du wissen" und Kontakte.
-- Gesundheitspass, Training, Stalltage bleiben auf das eigene Pferd beschränkt.
begin;
drop policy if exists "horses_select" on public.horses;
create policy "horses_select" on public.horses for select using (public.is_member() or public.is_guest());
drop policy if exists "hc_select" on public.horse_contacts;
create policy "hc_select" on public.horse_contacts for select using (public.is_member() or public.is_guest());
drop policy if exists "pferde_read" on storage.objects;
create policy "pferde_read" on storage.objects for select using (bucket_id = 'pferde' and (public.is_member() or public.is_guest()));
-- Namen/Telefon der Besitzerinnen und eingetragener Kontakte sichtbar
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select using (
  public.is_member() or id = auth.uid() or (public.is_guest() and (
    role = 'admin' or guest_horse_id = public.guest_horse()
    or exists (select 1 from public.horses h where h.owner_id = profiles.id)
    or exists (select 1 from public.horse_contacts c where c.user_id = profiles.id))));
commit;
