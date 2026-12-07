# Ponyhof Manager

Stallverwaltung für unsere Selbstversorger-Gemeinschaft, als App für den Handy-Startbildschirm.

## Was die App kann

- **Anmeldung** mit eigenem Konto (E-Mail + Passwort). Konten legt die Admin unter Mehr → Team an.
- **„Kann heute jemand?“**: Hilfe-Anfrage an alle per Push, wer übernimmt, tippt „Mach ich“.
- **Wochenend-Dienste** (Fr abends, Sa morgens/abends, So morgens/abends): abstimmen, übernehmen, einteilen.
- **Aufgaben**: selbst eintragen oder einteilen, wiederkehrend (täglich, wöchentlich, alle 2 Wochen, monatlich).
- **Chat**: Stallchat für alle und Einzelchats.
- **Kalender**: Termine (Hufschmied, Tierarzt …) mit „Ich bin dabei“ samt Pferd, Abwesenheiten, Abo-Link für iPhone/Google.
- **Pferde**: Foto, Steckbrief mit Geburtstag, Tagesstatus (Weide, Decke …), „Das solltest du wissen“, Heu und Kraftfutter,
  Gesundheitspass mit Erinnerungen, Trainingsplan, Trainingstagebuch mit Wochenziel und Serie.
- **Stalltage & Vertretung** je Pferd: wer an welchem Tag da ist (auch Pflegebeteiligung von außen), Vertretungen mit Telefon;
  einmaliger Tausch für einzelne Tage; Startseite zeigt „Heute im Stall“ und markiert Abwesende.
- **Defekt melden**: was, wo, wie dringend, mit Foto; „Gefährlich, sofort“ warnt alle per Push und auf der Startseite.
- **Profil**: Name, Geburtstag, Pferdefoto oder eigenes Bild als Profilbild, Lieblingsfarbe.
- **Feier-Animationen** beim Abhaken von Aufgaben (Feuerwerk, Raketen, Hufeisen- und Karotten-Regen).
- **Hof**: Stallmiete abhaken, Futterbestellungen, Mistabholung, Hof-To-dos.
- **Wunschliste** für Anschaffungen.
- **Koppeln & Weiden**: wer steht wann wo, Status (nutzbar, Ruhepause, gesperrt).
- **Vorräte**: Schätzung „reicht bis“ für Heu, Stroh usw. mit Erinnerung an alle.
- **Dokumente je Pferd**: PDFs/Fotos, privat oder für alle sichtbar.
- **Kosten je Pferd** (nur Besitzerin), **Abzeichen** und **Stalljahr-Rückblick**.
- **Mein Pferd** groß auf der Startseite.
- **Gastzugänge** (z. B. Pflegebeteiligung): bis zu 2 je Pferd, angelegt von Besitzerin oder Admin. Gäste sehen ihr Pferd
  (Training eintragen, Status setzen), für den Notfall Fütterung und Kontakte aller Pferde, Hilfe-Anfragen zu ihrem Pferd
  und den Pferde-Team-Chat (Gäste + Besitzerin + wer schreibt).

## Automatische Erinnerungen (18 Uhr, Geburtstage 8 Uhr)

| Wann | Was |
|---|---|
| Mittwoch | Dienstabstimmung fürs Wochenende an alle, die noch fehlen |
| Donnerstag | Offene Wochenend-Dienste an alle |
| Am Vortag | Eigener Dienst, fällige Aufgaben, Termine |
| 2 Tage vor Monatsende | Stallmiete an alle, die noch nicht abgehakt sind |
| 14 Tage, 1 Tag vorher und am Tag | Gesundheitspass (Impfung, Wurmkur …) an Besitzerin |
| Am Geburtstag, 8 Uhr | Geburtstag von Pferden und Mitgliedern an alle |
| Beim Eintragen einer Abwesenheit | Vertretungen aus der App |
| Bei Tausch | Wer übernimmt und Besitzerin |
| Bei Defekt-Meldung | Admins, bei „sofort“ alle; nach Reparatur die meldende Person |

## Technik

- Statische Web-App (`index.html`, `app.js`, `sw.js`) auf GitHub Pages, ohne Build-Schritt.
- Backend: Supabase-Projekt `qknswcngtzjnyvxjheus` (Region Frankfurt).
  - Datenbank und Rechte: `supabase/migrations/` (Row Level Security auf allen Tabellen)
  - Edge Functions: `push` (Push + Erinnerungen), `admin-users` (Konten), `calendar` (iCal-Abo)
  - Stündlicher `pg_cron`-Job ruft `push` mit `action: reminders` auf
- `config.js` enthält nur öffentliche Werte (Projekt-URL, anon-Schlüssel, öffentlicher VAPID-Schlüssel).
  Die geheimen Werte (`VAPID_PRIVATE`, `PUSH_SECRET`) liegen als Supabase-Secrets bzw. im Vault.
