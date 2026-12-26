# Homepage

**English** | [Deutsch](README.de.md)

**Build your own start page.** All the links that matter to you, laid out as tiles, like the apps on your phone. Add new tiles right on the page, drag them where you want them and put them into groups. No coding needed.

Your start page lives on your own web space, protected by a password, so you get the same tiles on your phone and your PC. All it needs is PHP, no database.

![Start page with tiles and two groups](docs/screenshot.png)

## Features

- **Tiles** with the site's favicon or your own image, sorted by drag and drop or with the arrow keys
- **Groups** that open like folders on a phone and can be nested
- **Password protected**, for a single user
- **Works on phone and desktop**, and can be added to the home screen
- **Dark and light mode**, remembered per device
- **Date and time** in the format of your browser, each of them optional
- **Backup** of everything in a single file, with export and import
- **Several devices**: all of them share the same links, and an outdated page cannot overwrite newer changes
- **18 languages**, chosen from your browser settings: Czech, Danish, Dutch, English, Finnish, French, German, Greek, Hungarian, Italian, Norwegian, Polish, Portuguese, Romanian, Spanish, Swedish, Turkish and Ukrainian

## Requirements

- PHP 8.1 or newer with the cURL extension
- HTTPS
- Apache with `.htaccess` support, or another web server with the rules below

## Installation

1. Copy all files to your web space, including the hidden `.htaccess` files:

   ```sh
   git clone https://github.com/alex-an-der/Homepage.git
   ```

2. Make sure PHP can write to the `data/` folder.
3. Open the page **right away** and set a password. Until you do, anyone who knows the address could set it.
4. Check that `https://your-domain.example/data/bookmarks.json` returns an error (403). If it shows anything else, your links may be readable by everyone.

### nginx

nginx ignores `.htaccess`, so block the private paths yourself. Place this before your PHP rules, and adjust the path if the page is in a subfolder:

```nginx
location ^~ /data/ { deny all; }
location ^~ /.git  { deny all; }
```

## Usage

Click the gear to edit. You can then add links and groups, drag tiles to sort them, and click a tile to change it. To move something into a group, click it and choose the group under **Location**.

Deleting a group keeps its contents: they move up one level.

## Your data

Everything is stored in the `data/` folder, which Git ignores:

| Path | Contents |
| --- | --- |
| `data/bookmarks.json` | Links, groups and settings |
| `data/img/` | Favicons and custom images |
| `data/auth.php` | Password hash and the key that signs the login cookie |

- **Backup:** click the gear, then **Export**. This single JSON file contains your links, groups, settings and images (embedded as Base64), but not your password. It is not encrypted. **Import** replaces everything with the contents of such a file. Alternatively, copy the `data/` folder.
- **New server:** install the page, set a password and import your backup.
- **Update:** run `git pull`, or replace all files except `data/`.
- **Forgotten password:** reset it on the server, in the folder of the page:

  ```sh
  rm data/auth.php
  ```

  Then open the page **right away** and set a new password. Until you do, anyone who knows the address could set one. All devices are signed out, your links are kept.

## Security: how signing in works

1. **You set one password** when you open the page for the first time. The server stores only a hash of it, never the password itself. A hash can be used to check a password, but not to read it.
2. **You sign in once on each device.** The server hashes what you typed and compares it with the stored hash.
3. **If it matches, your browser gets a cookie.** It contains an expiry date and a signature that only your server can create, but not your password.
4. **From then on, the cookie is your key.** The server checks the signature and the date on every request. If someone changes the cookie, the signature no longer fits and it is rejected.
5. **After 180 days the cookie expires**, and you sign in again on that device. Signing out deletes it right away.

Lost a device? Click the gear, then **Change password**. All other devices are signed out immediately.

## Good to know

- To fetch a title and favicon, your server requests the address you entered. No third-party favicon service is involved.
- After 10 failed sign-ins, an IP address is blocked for up to 15 minutes.

## Translations

Translations are machine-made, corrections are welcome.

To add a language: copy one of the files in `lang/`, name it after the two-letter language code (e.g. `hr.json`) and translate the values. The keys are the English texts. The language is picked up automatically, and missing texts appear in English.

## Run locally

```sh
php -S localhost:8000
```

Then open <http://localhost:8000>.

**Keep this one at home:** it is perfect for your own computer, but not for a network or the internet. PHP's built-in server ignores `.htaccess`, so anyone who can reach it could read your `data/` folder without a password.

## License

[MIT](LICENSE)

The following components have their own licenses:

- [SortableJS](https://github.com/SortableJS/Sortable), MIT License
- [Instrument Sans](https://github.com/Instrument/instrument-sans), SIL Open Font License 1.1

Their license texts are in [`assets/licenses/`](assets/licenses/).
