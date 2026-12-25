# Startseite

Private Landingpage mit eigenen Lesezeichen. PHP ab 8.0 mit cURL, keine Datenbank, kein Build-Schritt.

## Installation

1. Alle Dateien auf den Webspace laden, auch die versteckten `.htaccess`-Dateien.
2. Der Ordner `data/` muss für PHP beschreibbar sein.
3. Die Seite **sofort** aufrufen und ein Passwort festlegen. Bis dahin könnte das jeder tun, der die Adresse kennt.
4. Prüfen: `https://deine-domain/data/bookmarks.json` muss einen Fehler (403) liefern.

Die Seite nur über HTTPS nutzen, sonst geht das Passwort im Klartext übers Netz.

**nginx** ignoriert `.htaccess`. Dort muss `data/` von Hand gesperrt werden:
`location ^~ /data/ { deny all; }`

## Daten

- `data/bookmarks.json`: Lesezeichen in ihrer Reihenfolge
  (auch Gruppen; `parent` nennt die Gruppe eines Lesezeichens)
- `data/img/`: Favicons und eigene Bilder
- `data/auth.php`: Passwort-Hash. Datei löschen, um ein neues Passwort zu setzen; alle Geräte werden abgemeldet.

Für ein Backup den Ordner `data/` sichern. Beim Aktualisieren `data/` nicht überschreiben.

## Gruppen

Über das Zahnrad einschaltbar, ab Werk aus. Gruppen sind Kacheln, die eine eigene Seite öffnen (eine Ebene).
Beim Ausschalten erscheinen alle Lesezeichen wieder flach auf der Startseite, die Zuordnung bleibt gespeichert.

## Lokal starten

    php -S localhost:8000
