# Lamatna 2.0 registration

Django 5.2, MySQL 8.4 and Bootstrap 5.3, running in Docker.

| Address | For |
|---|---|
| `/` | Guest registration, English and Arabic |
| `/portal/` | Dashboard, attendees and filters, Excel files, event day |
| `/scan/` | Check-in on Zebra TC15 or any phone or PC with a scanner |
| `/portal/#people` | Open a guest to edit, move, resend or (event managers) delete them |
| `/portal/#settings` | Open or close registration, event details, seat limits |
| `/admin/` | Staff accounts |

## Run on this PC

```powershell
.venv\Scripts\python manage.py migrate
.venv\Scripts\python manage.py createcachetable
.venv\Scripts\python manage.py setup_roles
.venv\Scripts\python manage.py load_sample
.venv\Scripts\python manage.py runserver 8020
```

This uses SQLite and writes emails to `.mail/`. `load_sample` adds made-up attendees and two local sign-ins,
`portal` and `desk`; their password is in `registration/management/commands/load_sample.py`. It refuses to run in production.

Tests: `.venv\Scripts\python manage.py test`

## Put it on the server

1. Check the server can run MySQL 8.4. These must print a Compose version and `ok`:
   ```bash
   docker compose version
   grep -q sse4_2 /proc/cpuinfo && echo ok
   ```
2. Copy the project there without `.venv`, `.env`, `.mail`, `dev.sqlite3` or `prototype`.
3. `cp .env.example .env`, fill it in, then `chmod 600 .env`.
4. Start it and create the first administrator:
   ```bash
   docker compose up -d --build
   docker compose ps
   docker compose exec web python manage.py createsuperuser
   ```
5. Point the domain at it over https. `deploy/nginx.conf` is an example. Other web servers must also pass
   `Host`, `X-Real-IP` and `X-Forwarded-Proto`, replacing any values sent by the visitor.

Update later: copy the new files, then `docker compose up -d --build`. Never use `docker compose down -v`: it deletes the database.

## Before opening registration

- In the portal's **Settings**: check the event details (date, time, venue, allowed email domains) and the zones (names, seat limits).
- Add staff in the portal's **Settings** under **Staff accounts** (or in `/admin/` under **Users**), each with one kind of access: *Event managers* (everything, including Settings), *Portal staff* (portal without Settings) or *Check-in staff* (scanner only). *Staff status* is only for people who need `/admin/`.
- The mail domain needs SPF, DKIM and DMARC records. Send tests to a DMT inbox and to Outlook, and check the QR code shows.
- Open registration with the button at the top of **Settings**.
- Back up daily, for example in cron: `0 2 * * * sh /path/to/lamatna/deploy/backup.sh`

## Zebra TC15

1. In **DataWedge**, make a profile for Chrome. Turn on *Barcode input* and *Keystroke output*, and in
   *Basic data formatting* turn on *Send ENTER key*.
2. Open `/scan/` in Chrome, sign in, and name the desk. Turn the media volume up for the beep.
3. Set the device's screen timeout to its longest value.

USB scanners on a PC work the same way. Keep the PC's keyboard set to English while scanning.

If the Wi-Fi drops, the screen says *No answer*: scan the same guest again and it won't be counted as already used.
Check-in needs a connection, so keep a printed or downloaded attendee list at the help desk.

## Staff tools

- **Add or correct a person:** Attendees, then Add person, or open someone and choose Edit details. A new email address gets a new confirmation automatically.
- **Many people at once:** tick people, or filter the list, tick the top box and choose "Select all". Then change their zone, send the confirmation again or send a reminder.
- **Reminders:** you see the message and the number of people before sending. New registrations always get their confirmation first. The Reminders tab shows progress and can stop a reminder that is still sending.
- **Daily report:** Overview, then Daily report. Print it, save it as a PDF, email it now, or have it sent every day until the event. The daily email is sent by the same `send_emails` worker as the confirmations.
- **History:** each person's panel shows who changed what and when.

A guest opening a reminder also counts as opening their QR code email, because the reminder carries the same QR code.

## Good to know

- Email opens are approximate: some mail apps block the tracking image and others load it automatically.
- Registration numbers have 4 digits. The QR code also holds a secret part, so a number alone works only when staff type it in the scanner page: check the name first.
- Moving someone to another zone keeps their QR code valid. Send the email again to update its centre colour.
- The website sends confirmations and reminders by itself, and retries when someone next opens a page. The `send_emails --loop` worker is optional without Docker, but the automatic daily report needs it. Both can run together: a lock stops double sending.
- See what the email sender is doing: `docker compose logs -f worker`
