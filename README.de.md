# Homepage

[English](README.md) | **Deutsch**

**Bau dir deine eigene Startseite.** Alle Links, die dir wichtig sind, liegen als Kacheln vor dir, wie die Apps auf deinem Handy. Neue Kacheln legst du direkt auf der Seite an, verschiebst sie mit dem Finger oder der Maus und fasst sie in Gruppen zusammen. Ganz ohne Programmieren.

Deine Startseite liegt auf deinem eigenen Webspace, geschützt mit einem Passwort. So sieht sie auf Handy und PC gleich aus. Du brauchst nur PHP, keine Datenbank.

![Startseite mit Kacheln und zwei Gruppen](docs/screenshot.png)

## Was die Seite kann

- **Kacheln** mit dem Favicon der Website oder einem eigenen Bild. Sortiert wird mit der Maus, dem Finger oder den Pfeiltasten.
- **Gruppen**, die sich wie Ordner auf dem Handy öffnen. Eine Gruppe kann auch weitere Gruppen enthalten.
- **Passwortschutz** für eine Person
- **Für Handy und PC**, auf Wunsch mit eigenem Symbol auf dem Startbildschirm
- **Heller und dunkler Modus**, den sich jedes Gerät einzeln merkt
- **Datum und Uhrzeit** im gewohnten Format, einzeln abschaltbar
- **Backup** in einer einzigen Datei, die du jederzeit wieder importieren kannst
- **Mehrere Geräte** mit denselben Links. Ist die Seite auf einem Gerät veraltet, kann sie neuere Änderungen nicht überschreiben.
- **18 Sprachen**, passend zur Einstellung deines Browsers: Dänisch, Deutsch, Englisch, Finnisch, Französisch, Griechisch, Italienisch, Niederländisch, Norwegisch, Polnisch, Portugiesisch, Rumänisch, Schwedisch, Spanisch, Tschechisch, Türkisch, Ukrainisch und Ungarisch

## Was du brauchst

- PHP ab Version 8.1 mit cURL
- HTTPS
- Apache mit `.htaccess`. Andere Webserver gehen auch, brauchen aber die Regeln weiter unten.

## Installation

1. Kopiere alle Dateien auf deinen Webspace, auch die versteckten `.htaccess`-Dateien:

   ```sh
   git clone https://github.com/alex-an-der/Homepage.git
   ```

2. Gib PHP Schreibrechte für den Ordner `data/`.
3. Öffne die Seite **sofort** und lege dein Passwort fest. Sonst könnte dir jemand zuvorkommen, der die Adresse kennt.
4. Rufe zur Kontrolle `https://deine-domain.example/data/bookmarks.json` auf. Hier muss ein Fehler (403) erscheinen. Wenn nicht, kann womöglich jeder deine Links lesen.

### nginx

nginx beachtet keine `.htaccess`-Dateien, deshalb musst du die privaten Ordner selbst sperren. Die folgenden Zeilen gehören vor deine PHP-Regeln. Liegt die Seite in einem Unterordner, passe die Pfade an:

```nginx
location ^~ /data/ { deny all; }
location ^~ /.git  { deny all; }
```

## Bedienung

Mit dem Zahnrad schaltest du das Bearbeiten ein. Jetzt kannst du Links und Gruppen anlegen und die Kacheln an eine andere Stelle ziehen. Klickst du eine Kachel an, kannst du sie ändern und unter **Liegt in** auch in eine Gruppe verschieben.

Löschst du eine Gruppe, geht ihr Inhalt nicht verloren. Er rückt einfach eine Ebene nach oben.

## Deine Daten

Alle Daten liegen im Ordner `data/`. Git lässt ihn unberührt.

| Pfad | Inhalt |
| --- | --- |
| `data/bookmarks.json` | Links, Gruppen und Einstellungen |
| `data/img/` | Favicons und eigene Bilder |
| `data/auth.php` | Passwort-Hash und Schlüssel für das Anmelde-Cookie |

- **Backup:** Klicke auf das Zahnrad und dann auf **Exportieren**. Du bekommst eine einzige JSON-Datei mit allen Links, Gruppen, Einstellungen und Bildern (als Base64 eingebettet). Dein Passwort ist nicht dabei, die Datei selbst ist aber unverschlüsselt. Mit **Importieren** spielst du sie wieder ein, dabei wird der bisherige Stand ersetzt. Du kannst stattdessen auch den Ordner `data/` kopieren.
- **Umzug auf einen neuen Server:** Installiere die Seite dort, lege ein Passwort fest und importiere dein Backup.
- **Update:** Führe `git pull` aus. Ohne Git ersetzt du alle Dateien außer dem Ordner `data/`.
- **Passwort vergessen:** Lösche auf dem Server im Ordner der Seite diese Datei:

  ```sh
  rm data/auth.php
  ```

  Öffne die Seite danach **sofort** und lege ein neues Passwort fest, bevor es jemand anders tut. Alle Geräte sind dann abgemeldet, deine Links bleiben erhalten.

## Sicherheit: So funktioniert die Anmeldung

1. **Beim ersten Öffnen legst du ein Passwort fest.** Der Server speichert nicht das Passwort, sondern nur einen Hash davon. Damit kann er deine Eingabe prüfen, das Passwort lässt sich daraus aber nicht ablesen.
2. **Auf jedem Gerät meldest du dich einmal an.** Der Server vergleicht deine Eingabe mit dem gespeicherten Hash.
3. **Ist das Passwort richtig, bekommt dein Browser ein Cookie.** Darin stehen nur ein Ablaufdatum und eine Signatur, die allein dein Server erzeugen kann. Dein Passwort steht nicht darin.
4. **Von da an weist dich das Cookie aus.** Der Server prüft es bei jeder Anfrage. Hat es jemand verändert, passt die Signatur nicht mehr, und der Server lehnt es ab.
5. **Nach 180 Tagen läuft das Cookie ab.** Dann meldest du dich auf diesem Gerät neu an. Meldest du dich vorher selbst ab, wird es sofort gelöscht.

Du hast ein Gerät verloren? Klicke auf das Zahnrad und dann auf **Passwort ändern**. Damit meldest du sofort alle anderen Geräte ab.

## Gut zu wissen

- Titel und Favicon holt dein Server direkt von der Website, die du einträgst. Ein Favicon-Dienst ist nicht dazwischengeschaltet.
- Nach 10 falschen Passwörtern ist die IP-Adresse bis zu 15 Minuten lang gesperrt.

## Übersetzungen

Die Übersetzungen stammen von einer KI. Wenn dir ein Fehler auffällt, freue ich mich über eine Korrektur.

Du möchtest eine Sprache ergänzen? Kopiere eine Datei aus `lang/`, benenne sie nach dem Sprachcode aus zwei Buchstaben, zum Beispiel `hr.json`, und übersetze jeweils den Text hinter dem Doppelpunkt. Das englische Original davor muss unverändert bleiben. Die neue Sprache wird automatisch erkannt. Fehlt ein Text, erscheint er auf Englisch.

## Lokal ausprobieren

```sh
php -S localhost:8000
```

Danach erreichst du die Seite unter <http://localhost:8000>.

**Bitte nur auf dem eigenen Rechner:** Für ein Netzwerk oder das Internet ist der eingebaute PHP-Server nicht geeignet. Er beachtet keine `.htaccess`-Dateien, und so könnte jeder, der ihn erreicht, den Ordner `data/` ohne Passwort lesen.

## Lizenz

[MIT](LICENSE)

Zwei Bestandteile haben eigene Lizenzen:

- [SortableJS](https://github.com/SortableJS/Sortable): MIT-Lizenz
- [Instrument Sans](https://github.com/Instrument/instrument-sans): SIL Open Font License 1.1

Die Lizenztexte findest du unter [`assets/licenses/`](assets/licenses/).
