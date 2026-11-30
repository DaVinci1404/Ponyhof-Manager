# Ponyhof Manager

Stallverwaltung für unsere Selbstversorger-Gemeinschaft, als App für den Handy-Startbildschirm.

## Was die App kann

- **Anmeldung** mit eigenem Konto (E-Mail + Passwort). Konten legt die Admin unter Mehr → Team an.
- **„Kann heute jemand?“**: Hilfe-Anfrage an alle per Push, wer übernimmt, tippt „Mach ich“.
- **Wochenend-Dienste** (Fr abends, Sa morgens/abends, So morgens/abends): abstimmen, übernehmen, einteilen.
- **Aufgaben**: selbst eintragen oder einteilen, wiederkehrend (täglich, wöchentlich, alle 2 Wochen, monatlich).
- **Chat**: Stallchat für alle und Einzelchats.
- **Kalender**: Termine (Hufschmied, Tierarzt …) mit „Ich bin dabei“ samt Pferd, Abwesenheiten, Abo-Link für iPhone/Google.
- **Pferde**: Foto, Steckbrief, Heu und Kraftfutter, Trainingsplan und Trainingstagebuch.
- **Hof**: Stallmiete abhaken, Futterbestellungen, Mistabholung, Hof-To-dos.
- **Wunschliste** für Anschaffungen.

## Automatische Erinnerungen (jeweils 18 Uhr)

| Wann | Was |
|---|---|
| Mittwoch | Dienstabstimmung fürs Wochenende an alle, die noch fehlen |
| Donnerstag | Offene Wochenend-Dienste an alle |
| Am Vortag | Eigener Dienst, fällige Aufgaben, Termine |
| 2 Tage vor Monatsende | Stallmiete an alle, die noch nicht abgehakt sind |

## Technik

- Statische Web-App (`index.html`, `app.js`, `sw.js`) auf GitHub Pages, ohne Build-Schritt.
- Backend: Supabase-Projekt `qknswcngtzjnyvxjheus` (Region Frankfurt).
  - Datenbank und Rechte: `supabase/migrations/` (Row Level Security auf allen Tabellen)
  - Edge Functions: `push` (Push + Erinnerungen), `admin-users` (Konten), `calendar` (iCal-Abo)
  - Stündlicher `pg_cron`-Job ruft `push` mit `action: reminders` auf
- `config.js` enthält nur öffentliche Werte (Projekt-URL, anon-Schlüssel, öffentlicher VAPID-Schlüssel).
  Die geheimen Werte (`VAPID_PRIVATE`, `PUSH_SECRET`) liegen als Supabase-Secrets bzw. im Vault.
