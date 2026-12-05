# Doin’ My Best

Steven's calendar, tasks, notes, habits, hobbies, and (soon) money, in one calm web app that installs to the iPhone home screen.

## What's in Phase 1

- **Today**: today's tasks, Waiting, Done today, habits, the day's daily note (edited right there), and the day's meetings on a timeline (on iPhone, an "Up next" card). Turn sections on or off and reorder them in Settings. The top line shows the weather (conditions, now, high, and low) once a location is set in Settings (°F or °C; data from Open-Meteo).
- **Review**: anything whose date has passed lands here instead of piling up on Today. Move it to today, tomorrow, next week, a date, someday, or no date.
- **Inbox**: anything captured without an area or project.
- **Tasks**: everything is a task, and any task can have sub-tasks. Five areas (Work, Home, Family, Health, Personal) and an Upcoming list. Top-level work tasks get the next **A-number** automatically (A + two-digit year + four-digit count, restarting each January, e.g. A260001); sub-tasks and personal tasks don't, and a sub-task shows which task it belongs to. E- and M-numbers typed into a title show as tags.
- **A-numbers**: a register of every number, with the next number shown and editable. Click any number to change or remove it.
- **Notes**: notes, meeting notes (date, time, people, linked task), and daily notes, written as Workflowy-style outlines: every line is a bullet; Tab and Shift+Tab indent and outdent a bullet with everything under it; ⌥⇧↑/↓ (or ⌘⇧↑/↓) move it; ⌘↑/⌘↓ or the arrow beside a bullet collapse and expand it (remembered on every device); ⌘Enter marks it done; `[ ]` makes a to-do. Bold, italics, links, and `[[links]]` format as you type, and `[[` suggests tasks, people, and notes. Notes are stored as markdown nested lists. Daily notes start from a template set in Settings (sections are bold top-level bullets) and have previous/next day arrows.
- **People**: work and personal; meetings and mentions; gift ideas per person.
- **Hobbies**: Watch, Read, Listen, Play, Games (and any list you add). Groceries live under Home.
- **Calendars**: Google calendars connected by their secret iCal links (Settings → Calendars) show on Today: an hour-by-hour timeline on desktop, and on a phone the next event plus the rest of the day. Repeats, moved occurrences, and time zones are handled; tapping an event opens or starts its meeting note. Read-only, refreshed every 10 minutes.
- **Settings**: accent color, light/dark, calendars, Today sections, the daily note template, weather unit and location, habits, the iPhone capture shortcut, the markdown copy, and passkeys.

### Adding things

Press **N** or **New** (desktop) or the **+** button (iPhone), then pick **Task**, **Note**, **Meeting**, or **Jot**. Tasks can take an area and a day; meetings take a date and time; jots go under the section you pick in today's daily note. In Task, this shorthand also works:

| You type | It becomes |
|---|---|
| `watch: Severance` | an item on Watch (also `read:`, `listen:`, `play:`, `games:`) |
| `g: oat milk` | an item on Groceries (`groceries:` works too) |
| `note: idea for the kickoff` | a new note |
| `call plumber #home tomorrow !` | a Home task, dated tomorrow, flagged |
| anything else | a task in the Inbox |

**⌘K** searches everything and jumps anywhere.

## Run it on Replit

1. In Replit, **Create Repl → Import from GitHub** and pick `doin-my-best/personal-os`.
2. Open **Database** (left tools) and create a **PostgreSQL** database. Replit adds `DATABASE_URL` for you.
3. Open **Secrets** and add `SETUP_CODE` with a long, private phrase.
4. Click **Deploy → Autoscale** (or **Reserved VM** if you want it always awake). Use the build and run commands from `.replit`; they're filled in automatically.
5. Open the deployed address, enter your setup code, and approve Face ID. That device is now your key.
6. On iPhone: open the address in Safari → **Share → Add to Home Screen**. Sign in with your passkey once.

To add another device: **Settings → Add a passkey for another device** while signed in, or use **Use setup code** on the sign-in screen.

## The markdown copy (optional, recommended)

Everything is mirrored to a separate private GitHub repo as Obsidian-friendly markdown (Tasks/, Notes/, Meetings/, Daily/, People/, Lists/, Habits/), about a minute after changes and hourly. Daily notes also list that day's meetings and finished tasks. Files you add outside those folders are left alone.

1. Create an empty private repo, e.g. `doin-my-best/personal-os-vault`.
2. GitHub → Settings → Developer settings → **Fine-grained tokens** → new token with access to only that repo and **Contents: Read and write**.
3. Add Replit secrets `GITHUB_TOKEN` (the token) and `VAULT_REPO` (`doin-my-best/personal-os-vault`). Redeploy.
4. Settings → Markdown copy → **Sync now** to confirm.

## iPhone capture shortcut

Settings → iPhone shortcut shows an address and key. In the Shortcuts app, make a shortcut that takes **Shortcut Input** (text or URL) and uses **Get Contents of URL**: method POST, header `Authorization: Bearer <key>`, JSON body `{"text": <Shortcut Input>}`. Turn on **Show in Share Sheet**. Anything you share lands in the Inbox (or a list, with the shorthand above).

## Develop

```sh
npm install --include=dev
npm run dev        # API on :8787, app on :5173 (embedded database in .data/)
npm test           # API and markdown-copy tests
npm run typecheck
npm run build      # builds dist/ (the app) and build/server.mjs (the whole server in one file)
```

**The deployment runs prebuilt files.** `dist/` and `build/server.mjs` are committed, and publishing just runs `node build/server.mjs`, so nothing needs installing on Replit. Every package is listed as a build-time dependency and `.npmrc` sets `omit=dev`, so the plain `npm install` Replit runs while publishing downloads nothing (its package firewall can block installs). After any change, run `npm run build` and commit both folders.

Schema changes: edit `server/db/schema.ts`, then `npm run db:generate`. Migrations run on start.

## Coming next

Phase 2: Monday (your Deliverables, read-only) and Google calendars (Personal, Family, Exchange). Phase 3: money via SimpleFIN. Phase 4: polish, notifications.

## Address: doinmybest.com/os

The app is built to live under `/os` (`vite.config.ts` sets the base; the server mounts everything at `/os`, and other paths redirect there). On Replit it's at `https://outlying-remarkable-hertz.replit.app/os/`; the public address is `https://doinmybest.com/os/`, through the Cloudflare Worker in `cloudflare/worker.js`:

1. In Cloudflare, doinmybest.com → DNS: an AAAA record, name `@`, address `100::`, proxied (until something else lives at the root).
2. Workers & Pages → create a Worker, paste `cloudflare/worker.js`, deploy.
3. The Worker's Settings → Domains & Routes → add the route `doinmybest.com/os*`.

Passkeys belong to the address they were made on. The server believes the Worker's `X-App-Host` only for hosts in `PUBLIC_HOSTS` (default `doinmybest.com`). The first sign-in at a new address uses **Use setup code** to make a passkey there.

The old root service worker (`/sw.js`) is answered with one that clears its caches and unregisters, so a pre-`/os` home-screen install moves over by itself.
