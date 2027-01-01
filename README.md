# Jesus First Camp App

Web-App für das **Jesus First Camp 26/27** (ICF Youth Zürich): Smallgroup-Challenges mit Foto-Upload, Galerie, Punkte und Rangliste sowie das Live-Spiel **Stadt Land Youth**.

Die App läuft im Browser, und man kann sie auf den Homescreen legen (iPhone: Teilen → „Zum Home-Bildschirm“). Es gibt keinen App Store.

## Demo zum Ausprobieren

**https://nicolugip-oss.github.io/jfc_app/**

Die Demo läuft auf GitHub Pages, und zwar komplett im Browser:
- Der Server-Code läuft direkt auf dem Handy, SQLite als WebAssembly.
- Die Daten bleiben auf dem Gerät. Mails werden keine verschickt.
- Zwei Bot-Smallgroups spielen Stadt Land Youth mit, damit man das Spiel auch allein testen kann.
- Über den Knopf **DEMO** oben rechts wechselt man zwischen Admin- und Teilnehmer-Ansicht.
- Logins: `lea@demo.ch` / `demo1234`, Admin: `admin` / `admin`

Die Demo wird bei jedem Push auf `main` automatisch neu gebaut (`.github/workflows/pages.yml`). Lokal baut man sie mit `npm run build:pages`, das Ergebnis liegt dann in `_site/`. Der Code dafür liegt in `demo/`: Dort werden Datenbank, Express, Uploads und Socket.IO für den Browser ersetzt.

Für das echte Camp, mit allen Handys live verbunden und mit Mails, braucht es den Server, siehe unten.

## Funktionen

**Für alle**
- **Registrieren mit E-Mail.** Danach kommt eine Bestätigungs-Mail, und erst mit dem Link darin ist das Konto aktiv. Bei der Registrierung erstellt man eine Smallgroup oder tritt einer bei.
- **Smallgroup einladen:** Die Person, welche die Smallgroup erstellt hat, teilt einen **Einladungslink** (z.B. per WhatsApp) oder zeigt den **Einladungs-QR-Code** auf dem Handy. Wer ihn öffnet bzw. scannt und sich registriert, landet direkt in der richtigen Gruppe. Den 5-stelligen Code kann man auch eintippen.
- **Passwort vergessen:** Ein Link per Mail ist 2 Stunden gültig.
- **Challenges** ansehen und **Fotos oder Videos hochladen** (z.B. für „Camp News“). Fotos werden automatisch verkleinert. Videos bis 200 MB gehen unverändert hoch, mit Fortschrittsanzeige und einem Vorschaubild. Wird eine Einreichung bewertet, bekommt die Smallgroup eine Meldung in der App und per Push.
- **Tasks für Bonuspunkte** (unter Challenges): Aufgaben, die man das ganze Camp lang erledigen kann, z.B. „Worship-Flashmob“: über 30 Leute singen mit euch einen Worship-Song, als Beweis ein Video. Hochladen und Bewerten wie bei Challenges, die Punkte zählen in der Rangliste als Bonus.
- **Bibel-TikTok (Task mit Abstimmung):** Jede Smallgroup lädt ein lustiges Video zu einer Geschichte aus der Bibel hoch. Direkt im Task sehen alle Smallgroups alle Videos und geben jedem fremden Video 1 bis 10 Punkte, auch direkt beim Anschauen. Es zählt eine Note pro Smallgroup, sie lässt sich bis zum Schluss ändern. Nach Durchschnitt gibt es 30 / 20 / 15 Bonuspunkte, alle anderen Videos geben 5. Das Resultat sehen alle, sobald die Abstimmung beendet ist. Auf der Startseite steht, wie viele Videos noch zu bewerten sind.
- **Antwortfelder für Rätsel und Quiz** (z.B. Black Stories, „Wer bin ich?“): Jede Frage hat ein Antwortfeld. Die Smallgroup tippt die Antworten direkt in der App ein, ein Foto ist dann freiwillig. Alle aus der Smallgroup sehen und ändern dieselben Antworten, auch gleichzeitig in verschiedenen Feldern. Die Lösungen sehen die Smallgroups erst nach der Deadline.
- **Gruppenbild:** Das Foto aus der **Start-Challenge** (kreatives Gruppenbild mit „Jesus First Camp 2026“ oder „JFC“) wird das Profilbild der Smallgroup: auf der Startseite, in der Rangliste und auf dem Beamer. Ohne Bild steht dort der Anfangsbuchstabe. In der **Rangliste** tippt man auf eine Smallgroup oder ihr Bild und sieht es gross. Mit „🖼️ Alle Gruppenbilder ansehen“ wischt man durch die Bilder aller Smallgroups.
- **Ankündigungen** oben auf der Startseite: Quick-Events (z.B. „Ping Pong Battle gegen ICF München“ mit Zeit und Ort), News und neue Challenges.
- **Push-Benachrichtigungen:** Mit „Aktivieren“ auf der Startseite einschalten, dann kommen Ankündigungen auch bei geschlossener App. Auf Android geht das direkt, auf dem iPhone ab iOS 16.4, wenn die App vorher zum Home-Bildschirm hinzugefügt wurde.
- **Galerie:** Fotos und Videos, die jemand selbst unter „Foto teilen“ hochlädt, neuste zuerst. Challenge-Einreichungen erscheinen nicht automatisch in der Galerie, sie bleiben bei der jeweiligen Challenge. Videos haben ein ▶ und spielen direkt in der App. Jedes Foto ist mit dem Namen der Smallgroup beschriftet (Fotos des Teams mit „ICF Youth“). Unter „Foto teilen“ lädt man Fotos mit Bildtext hoch, die eigenen kann man wieder löschen. Ein Foto lässt sich gross anzeigen, und man kann durch die Fotos wischen.
- **Live:** Lädt jemand ein Foto hoch, sehen es alle anderen sofort. Sie bekommen einen Hinweis, und Galerie und Startseite aktualisieren sich von selbst. Nach einem Funkloch oder wenn das Handy gesperrt war, lädt die App beim Zurückkommen automatisch nach.
- **App installieren:** Wer die Seite im Browser öffnet, sieht auf der Login-Seite die Anleitung (iPhone) bzw. einen „Installieren“-Knopf (Android).
- **Rangliste** mit Gruppenbild und Aufschlüsselung nach Challenges, Spiel und Bonus & Tasks
- **Stadt Land Youth** live mitspielen. Alle aus der Smallgroup können gleichzeitig auf ihren Handys mittippen. In der **Open Lobby** spielt jede Person für sich, ohne Smallgroup und ohne Rangliste.
- **Registrieren geht auch ohne Smallgroup** („Ohne“), z.B. nur für die Open Lobby. Beitreten kann man später auf der Startseite.

**Für Admins** (ein gemeinsames Admin-Konto, mehrere Leute können gleichzeitig eingeloggt sein)
- **Die Camp-Challenges und Tasks sind schon drin:** Start-Challenge „Euer JFC-Gruppenbild“, Rainbow Hunt (Tag 1), Black Stories – Bible Edition (3 Geschichten) und „Wer bin ich?“ (5 Rätsel) mit Antwortfeldern und Lösungen, Camp News, No Talent Talent Show sowie die Tasks Bibel-TikTok, Worship-Flashmob, Black Stories – Bonusrunde, Wer bin ich? – Bonusrunde, Neue Gesichter, Helfende Hände und Countdown ins 2027. Sie werden als **Entwürfe** angelegt, mit Titelbild (`server/challenge-presets.js`, Bilder in `server/presets/`). Kommen neue Vorlagen dazu, erscheinen sie nach dem nächsten Update auch auf einem laufenden Server als Entwurf. Was du gelöscht hast, kommt nicht zurück. Ersetzte Vorlagen (Kreuzworträtsel, Rätsel ohne Antwortfelder) verschwinden beim Update, solange sie unveränderte Entwürfe sind. Mit **„🚀 Freischalten“** gehen sie sofort live oder **⏰ automatisch zu einer gewählten Zeit** (z.B. ab der ersten Smallgroup-Zeit), auf Wunsch mit Ankündigung und Push. Mit **„📄 Duplizieren“** wird z.B. ein Rätsel für den nächsten Tag kopiert.
- Challenges und Tasks erstellen und bearbeiten: Art (Challenge oder Task), Titel, Beschreibung, Punkte, Titelbild, Deadline, Antwortfelder mit Lösung, Entwurf/sichtbar, automatisch freischalten am … und ob das Foto das Gruppenbild der Smallgroup wird. Das **Titelbild wird automatisch im JFC-Stil** aus dem Titel erzeugt (`public/cover.js`, mit mehreren Varianten). Ein eigenes Foto geht auch.
- Einreichungen bewerten
- **Abstimmung beenden:** Bei Tasks mit „⭐ Smallgroups bewerten gegenseitig ihre Videos“ siehst du im Task den Zwischenstand und welche Smallgroups noch nicht alles bewertet haben. Mit „🏆 Abstimmung beenden & Punkte vergeben“ rechnet die App die Plätze aus, verteilt die Punkte und informiert die Smallgroups. Mit „Abstimmung wieder öffnen“ nimmst du die Punkte zurück. Eine Deadline stoppt nur das Hochladen, bewerten kann man weiterhin. Bei gleichem Durchschnitt liegt vorne, wer mehr Bewertungen hat, sonst teilen sich die Videos den Platz.
- **Bonuspunkte** an eine oder mehrere Smallgroups vergeben (z.B. für eine Zusatz-Challenge). Negative Punkte sind auch möglich.
- Smallgroups verwalten: vorab erstellen, umbenennen, Leute verschieben, Passwort setzen, **Konten manuell freischalten** (falls eine Mail nicht ankommt)
- **Ankündigungen & Quick-Events** erstellen (Admin → Ankündigungen): Titel, Text, bei Quick-Events auch Zeit und Ort. Pro Ankündigung entscheidest du, ob eine **Push-Benachrichtigung** rausgeht. Beim Erstellen einer Challenge kannst du sie ebenfalls ankündigen und per Push melden.
- Fotos in der Galerie teilen, sie erscheinen mit dem Namen „ICF Youth“.
- **Bewerten mit Antwortfeldern:** Unter „Bewerten“ stehen Frage, Antwort und Lösung untereinander. Die App vergleicht jede Antwort mit der Lösung (✅ passt, 🟡 teilweise, ❌ passt nicht) und schlägt Punkte vor. Entscheiden tust du. Bei der Lösung kannst du Varianten mit / trennen, z.B. „Simson / Samson“.
- **Jedes Foto löschen:** Fotos in der Galerie antippen und „Löschen“ wählen. Challenge-Fotos löschst du bei der Challenge bzw. unter „Bewerten“ mit dem ✕. Das Foto verschwindet sofort bei allen. War es das Gruppenbild einer Smallgroup, verschwindet dieses auch. Ein Gruppenbild allein entfernst du unter Smallgroups mit „🖼️ Gruppenbild entfernen“.
- Rangliste verstecken, z.B. für die grosse Auflösung am Schluss
- Stadt Land Youth steuern (siehe unten)
- **Beamer-Ansicht** (`/#/beamer`) für die Leinwand: Lobby, Buchstabe mit Countdown, Live-Fortschritt, STOPP, Antworten, Spielstand
- **QR-Code & Plakat** (Admin → QR-Code & Plakat): A4-Plakat zum Ausdrucken mit QR-Code und Installationsanleitung für iPhone und Android, Vollbild-QR für den Beamer (`/#/qr`) und den QR-Code als Bild. Der Code zeigt auf `APP_URL`.
- **Live-Status** im Admin-Bereich: wie viele Personen gerade in der App sind, wie viele Push aktiviert haben, wie viel Speicher Fotos und Videos brauchen und wie viel noch frei ist.

## Stadt Land Youth: Ablauf

Es gibt zwei Spielarten, der Admin wählt sie beim Eröffnen:

- **👥 Smallgroups:** Smallgroups spielen gegeneinander, die Punkte zählen in der Rangliste (Ablauf unten).
- **🙋 Open Lobby:** Jede Person tritt einzeln bei und spielt für sich, auch ohne Smallgroup. Die Punkte zählen nur in diesem Spiel, die Rangliste bleibt unverändert. Die Rundenzahl ist frei: offen (bis der Admin das Spiel beendet) oder 1 bis 10. Der Admin kann mit „Selbst mitspielen“ auch mitmachen. Nach dem Spiel bleibt der **Endstand** im Spiel-Tab und auf dem Beamer sichtbar, bis das nächste Spiel startet. Der Push an alle ist hier nicht vorgewählt.

Ablauf mit Smallgroups:

1. Der Admin eröffnet ein Spiel. Er legt fest:
   - Kategorien, ein optionales Zeitlimit und die Buchstaben
   - **wie viele Runden** gespielt werden (1–3, Standard wie beim letzten Spiel). Nach der letzten Runde lässt die App keine weitere starten, der Admin beendet das Spiel.
   - **wie viele Handys pro Smallgroup mitschreiben** (1–4 oder unbegrenzt, Standard 2)
   - ob alle eine **Push-Nachricht** „Stadt Land Youth startet“ bekommen
2. Alle sehen auf der Startseite „Stadt Land Youth läuft!“, und beim Spiel-Tab erscheint ein roter Punkt. Eine Person tritt für die Smallgroup bei, dann ist die ganze Gruppe dabei, und diese Person schreibt mit.
3. Weitere Mitglieder nehmen mit „Ich schreibe mit“ einen freien Platz. Sind alle Plätze besetzt, sehen die anderen das Antwortblatt **live** (nicht bearbeitbar) und helfen mündlich. Wer seinen Platz freigibt, macht ihn für jemand anderen frei, auch mitten in der Runde. Der Server prüft die Grenze.
4. Der Admin startet die Runde. Auf allen Handys und auf dem Beamer **würfelt sich gleichzeitig ein Buchstabe aus**, dann zählt es **5 … 4 … 3 … 2 … 1** herunter.
5. Die Gruppen füllen die Kategorien aus. Die Eingaben werden live zwischen den Handys derselben Gruppe synchronisiert.
6. Sobald **eine Gruppe alles ausgefüllt hat und STOPP drückt, ist für alle Schluss**.
7. Der Admin sieht alle Antworten mit einem **Punktevorschlag** pro Kategorie: **5** = nur diese Smallgroup hat etwas Gültiges, **2** = das Wort hat sonst niemand, **1** = mindestens eine andere Smallgroup hat dasselbe Wort, 0 = leer, falscher Buchstabe oder **nur der Anfangsbuchstabe** (z.B. „B“ oder „B.“, das steht nach STOPP sofort bei allen auf 0). Er kann jede Antwort per Tipp ändern und vergibt dann die Punkte. Die Punkte sind bewusst klein, damit das Spiel vor jeder Session neben den Challenges nicht alles entscheidet (bei 8 Kategorien höchstens 40 pro Runde, meist eher 10–20). Die Werte stehen in `server/game.js` (`SCORING`).
8. Die Teilnehmenden sehen auf der **Startseite** eine Karte „Stadt Land Youth“ mit der Anzahl Runden, der laufenden Runde und den Punkten pro Kategorie.

## Go-Live-Checkliste (für ca. 170 Personen)

**Was es braucht**
1. **Server:** ein Linux-Server (Ubuntu/Debian) mit Docker, Ports 80 und 443 frei. Für 170 Personen reicht ein kleiner VPS: **2 CPU, 2 GB RAM**. Wegen der Videos sollten **mindestens 40 GB Speicher** frei sein. Der Lasttest unten lief mit gut 200 MB RAM.
2. **Domain:** z.B. `app.jesusfirst.ch`. Ein DNS-Eintrag (A-Record) muss auf die IP des Servers zeigen. Das HTTPS-Zertifikat holt Caddy automatisch. Ohne HTTPS gibt es keine Push-Nachrichten und keine Installation aufs Handy.
3. **Mail (SMTP):** ein Postfach, z.B. `noreply@…` auf eurer Domain. Es muss **mindestens 300 Mails pro Tag** versenden dürfen (Bestätigungen plus „Passwort vergessen“). Die Zugangsdaten trägt ihr selbst in die `.env` auf dem Server ein. SPF/DKIM für die Domain helfen, dass die Mails nicht im Spam landen.

**Ablauf**
4. **Installieren:** siehe unten, ein Befehl auf dem Server.
5. **Test mit dem Leiterteam:** Admin-Login, eine Challenge freischalten, mit ein paar Handys (iPhone und Android) registrieren, Push aktivieren, ein Foto und ein Video hochladen, eine Runde Stadt Land Youth spielen.
6. **Vor dem Camp registrieren lassen:** Link oder QR-Code ein paar Tage vorher an die Smallgroup-Leiter schicken. Sie erstellen ihre Smallgroup und laden ihre Leute mit dem Einladungslink bzw. Einladungs-QR ein. So kommen die Bestätigungs-Mails nicht alle gleichzeitig am ersten Abend.
7. **Im Camp:** Plakat (Admin → QR-Code & Plakat) beim Eingang und Info-Point aufhängen, am ersten Abend den QR-Code auf den Beamer. Challenges im richtigen Moment freischalten (mit Push) oder vorher mit ⏰ planen. Eine Person mit Zugang zum Server sollte erreichbar sein.

**Was die App bei 170 Personen aushält** (Lasttest mit 170 simulierten Handys, 34 Smallgroups)
- 170 Registrierungen gleichzeitig: in 1,5 s erledigt, ohne Fehler
- 170 Handys dauerhaft live verbunden
- Push an alle 170 Geräte: nach 0,8 s verschickt
- 34 Smallgroups laden gleichzeitig Fotos hoch (je 0,15 s). Die Live-Meldungen werden gebündelt: pro Handy 2 statt 68 Neuladevorgänge.
- Stadt Land Youth mit 68 schreibenden Handys und 102 Zuschauenden: STOPP kommt bei allen 170 innert 5 ms an

## Auf dem eigenen Server betreiben## Auf dem eigenen Server betreiben

### Variante A: Installationsskript (empfohlen)

Auf dem Server:

```bash
curl -fsSL https://raw.githubusercontent.com/nicolugip-oss/jfc_app/main/install.sh -o install.sh
sudo bash install.sh
```

Das Skript macht Folgendes:
- Es installiert Docker, falls es noch fehlt.
- Es holt die App nach `/opt/jfc_app`.
- Es fragt Domain, Admin-Passwort und Mail-Zugang ab und speichert sie in `/opt/jfc_app/.env`. Die Datei ist nur für root lesbar.
- Es startet die App zusammen mit **Caddy**, das automatisch das HTTPS-Zertifikat holt.
- Es prüft, ob die Anmeldung beim Mailserver klappt. Wenn nicht, sagt es warum und fragt den Mail-Zugang nochmals ab.

Erneut ausführen = Update auf die neuste Version, die Einstellungen bleiben dabei erhalten:
```bash
sudo bash /opt/jfc_app/install.sh
```

Einstellungen ändern (Domain, Admin-Passwort, Mail-Zugang). Die Passwörter werden dabei sichtbar abgefragt, damit Tippfehler auffallen. Mit Enter behältst du den bisherigen Wert:
```bash
sudo bash /opt/jfc_app/install.sh einstellungen
```

### Variante B: Docker von Hand

```bash
git clone https://github.com/nicolugip-oss/jfc_app.git
cd jfc_app
cp .env.example .env      # Werte ausfüllen (DOMAIN, Admin-Passwort, SMTP)
docker compose up -d --build
```

- Logs: `docker compose logs -f app`
- Update: `git pull && docker compose up -d --build`
- Datenbank und Fotos liegen im Docker-Volume `jfc-data`.

Läuft auf dem Server schon ein anderer Webserver auf 80/443, startest du nur die App mit `docker compose up -d --build app`. Sie ist dann auf `127.0.0.1:3000` erreichbar, und du leitest sie über den bestehenden Webserver weiter. Bei nginx müssen WebSockets durchgelassen werden (`proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";`), sonst läuft Stadt Land Youth nicht live.

### Variante C: direkt mit Node.js (ab Version 22.13)

```bash
npm ci --omit=dev
cp .env.example .env      # Werte ausfüllen
npm start
```

Damit die App nach einem Neustart des Servers automatisch wieder startet, braucht es z.B. `systemd` oder `pm2`, dazu einen Reverse-Proxy mit HTTPS. Die Daten liegen in `./data` (oder `DATA_DIR`).

### Backups

- Die App sichert die Datenbank **automatisch jeden Tag** nach `/data/backups/`. Die letzten 14 Tage bleiben erhalten.
- Komplettes Backup inkl. aller Fotos: `docker compose exec -T app tar czf - -C /data . > jfc-backup-$(date +%F).tgz`

## Einstellungen (`.env`)

| Variable | Bedeutung |
|---|---|
| `ADMIN_PASSWORD` | Passwort fürs Admin-Konto. Beim Login ins Feld „E-Mail“ einfach `admin` eingeben. Wird das Passwort geändert, werden alle Admin-Geräte ausgeloggt. |
| `ADMIN_USERNAME` | Login-Name des Admins (Standard `admin`) |
| `DOMAIN` | Domain der App, z.B. `jfc.example.ch` (für HTTPS mit Caddy) |
| `APP_URL` | Öffentliche Adresse, z.B. `https://jfc.example.ch` (für die Links in den Mails; Standard: `https://DOMAIN`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Zugang zum Mailserver. Port 587 = STARTTLS, Port 465 = SSL. |
| `MAIL_FROM` | Absender, z.B. `Jesus First Camp <noreply@icf.church>` |
| `EMAIL_VERIFICATION` | `off` = Konten sind ohne Mail-Bestätigung sofort aktiv (Notfall-Schalter) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional: eigene Schlüssel für Push. Ohne Angabe werden sie beim ersten Start erzeugt und in der Datenbank gespeichert. Push funktioniert nur über HTTPS. |
| `REGISTRATION_CODE` | Optionaler Camp-Code, ohne den man sich nicht registrieren kann |
| `MAX_VIDEO_MB` | Maximale Grösse pro Video in MB (Standard `200`) |
| `PRESET_CHALLENGES` | `off` = die Camp-Challenges und Tasks nicht als Entwürfe anlegen |
| `DATA_DIR`, `PORT` | Datenordner (Standard `./data`) und Port (Standard `3000`) |

Ohne SMTP-Einstellungen werden die Mails nur in der Server-Konsole ausgegeben (zum Testen). Im Admin-Bereich erscheint dann ein Hinweis, und neue Konten können dort von Hand freigeschaltet werden.

**Tipp zum Mailversand:** Eine Absender-Adresse der eigenen Domain mit korrekt eingerichtetem SPF/DKIM landet seltener im Spam. Falls nötig, gibt es auch Dienste wie Brevo oder Postmark mit SMTP-Zugang.

## Design

Farben stehen oben in `public/style.css`. Das Logo liegt in `public/logo.png`, die Icons in `public/icon-*.png`. Die Schrift ist [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL Open Font License, Lizenz in `public/fonts/`). Sie wird selbst gehostet, es gibt also keine Verbindung zu Google Fonts.

## Technik

- `server/index.js`: Express-Server, Socket.IO (Echtzeit), Auslieferung der Bilder (nur eingeloggt)
- `server/routes.js`: REST-API (Registrierung, Login, Smallgroups, Challenges, Galerie, Punkte, Admin)
- `server/game.js`: Spiellogik von Stadt Land Youth. Der Server bestimmt Buchstabe, Zeiten und STOPP.
- `server/mail.js`: Mailversand (Bestätigung, Passwort zurücksetzen)
- `server/db.js`: SQLite-Datenbank (in Node.js eingebaut, nichts zu installieren)
- `server/push.js`: Web Push (höchstens 25 Nachrichten gleichzeitig, abgelaufene Abos werden entfernt)
- `server/challenge-presets.js`, `server/seed.js`: die festen Camp-Challenges und Tasks
- `public/vendor/qrcode.js`: QR-Code-Generator (Kazuhiko Arase, MIT-Lizenz)
- `public/`: Frontend ohne Build-Schritt (`app.js`, `style.css`)

Sicherheit:
- Passwörter werden mit scrypt gehasht, im Hintergrund-Thread. So bremsen viele Logins gleichzeitig das Spiel nicht aus.
- Die Links in den Mails sind einmalig gültig, in der Datenbank liegt nur ihr Hash.
- Fotos sind nur für eingeloggte Personen abrufbar.
- Login-Versuche und Mailversand werden pro E-Mail-Adresse gebremst. Das ist wichtig, weil im Camp-WLAN alle dieselbe IP haben.
