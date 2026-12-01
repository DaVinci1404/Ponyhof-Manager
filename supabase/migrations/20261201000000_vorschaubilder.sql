-- Kleine Vorschaubilder für Pferdefotos (für Profilbilder und Kacheln)
alter table public.horses add column if not exists thumb_path text;
