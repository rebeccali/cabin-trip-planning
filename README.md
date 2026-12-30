# Cabin Trip Planner

A self-hosted planner for group trips and events: cabin weekends, birthday getaways, reunions, ski trips. One shared link gives the whole crew a place to compare stays, sort out flights and carpools, build the schedule, plan meals and groceries, divvy up who brings what, and settle expenses at the end.

![Cabin Trip Planner: comparing stays for a group New Year's trip](docs/screenshots/stays.png)

<sub>All screenshots show a made-up demo event, "Snowed-In New Year's 2027": eight friends, four nights at a Lake Tahoe cabin. Regenerate them with `npm run build && npm run screenshots`.</sub>

## Features

### Organizer dashboard

Run several events at once. Each trip gets its own unguessable invite link, an optional password, and an at-a-glance count of stays, people, activities, meals and expenses.

![Organizer dashboard with two trips](docs/screenshots/admin.png)

### Stays comparison

Line up candidate cabins and rentals side by side: total and per-night price, an automatic per-person estimate based on who's likely coming, drive time from your home city, bedrooms, beds, baths, and hot tub or sauna. Sort and filter, then pick one. An optional Gemini assistant can pull these details out of a pasted listing.

### Details & Crew

Once a stay is chosen it becomes the trip's home base, with dates, a Google Maps link and check-in notes. The crew list tracks contacts, Venmo handles, dietary needs and how likely each person is to come, which feeds the headcount everywhere else.

![Chosen stay and crew list](docs/screenshots/details.png)

### Flights

For people flying in, collect flight options with passengers, stops, times and fares. Paste a flight link or itinerary text to autofill the row, then mark the ones people actually booked.

![Flight options for the guests flying in](docs/screenshots/flights.png)

### Carpooling

Separate **There** and **Back** tables, so cars can differ each way. Each seat has a pickup or drop-off note, and anyone not in a car yet is called out at the top.

![Carpools there and back](docs/screenshots/carpool.png)

### Activities & Schedule

A shared wishlist of things to do, with links and notes, plus a compact day-by-day schedule. Start an entry with a time ("9am pancakes") and it sorts itself.

![Activities wishlist and day-by-day schedule](docs/screenshots/activities.png)

### Meals & Groceries

Dinner slots are created automatically for every night of the trip. Assign a lead chef, sous chefs and cleaners, keep everyone's dietary restrictions in view, and attach recipes. Recipes scale to the group, and their ingredients roll up into one aggregated grocery checklist alongside one-off items.

![Meal plan, dietary restrictions and grocery list](docs/screenshots/meals.png)

### Stuff to bring

Two plain-text lists: shared gear (with `#` subheadings and automatic name tags for who's bringing it) and what everyone should pack for themselves.

![Shared and individual packing lists](docs/screenshots/packing.png)

### Expenses & Settle up

Choose **Log expense / payment** to record a shared cost or money already sent between two people. Payments include a date and optional note, appear in the expense list, and update the remaining balances. You can edit or delete either kind of entry.

Expenses split evenly by default across everyone or the people you select. Choose **Uneven split** for anything else, preview each person's share, and select **Approve** to apply it before saving:

- **Ratio** (the default) starts everyone at 1 share. Step people up or down, or to 0 to leave them out.
- **Dollars** takes exact amounts for some people. **Allocate the rest** divides what is left evenly among everyone still blank, and re-divides it if the expense amount changes.
- **Percent** takes percentages that total 100%.

**Copy uneven split** reuses the split from another expense, so each person covers the same proportion. Dollar splits copy as proportions, because the new expense can have a different total. Shares are rounded to cents and always add up to the expense total.

Settle-up routes remaining balances through one hub person, with Venmo links and a paid checklist.

![Expense log and settle-up through one person](docs/screenshots/expenses.png)

### Beds

An optional, free-form table for room and bed assignments, turned on per trip.

![Bed assignments](docs/screenshots/beds.png)

### Built for phones

Every tab stays on screen at phone width (CI checks this on Pixel, iPhone and iPad mini sizes), so guests can check the plan from the car.

<p>
  <img src="docs/screenshots/phone-details.png" alt="Trip details on a phone" width="260">
  <img src="docs/screenshots/phone-activities.png" alt="Activities on a phone" width="260">
  <img src="docs/screenshots/phone-expenses.png" alt="Expenses on a phone" width="260">
</p>

### Also included

- **Live updates**: changes sync instantly to everyone who has the trip open.
- **Themes**: eight color themes per trip.
- **Daily backups**: an automatic JSON snapshot of each trip for every day it's underway.
- **One-click updates**: the organizer can update the app from inside a trip.

## Architecture & Security

- **Runtime**: Node.js 22.13+ (built-in `node:sqlite` in WAL mode) + TypeScript + Hono + React 19 + Tailwind CSS v4.
- **Single process**: `npm run build` compiles the SPA to `dist/public` and the API server to `dist/server`. One Node process listens on `127.0.0.1:3847` behind your reverse proxy or Cloudflare Tunnel.
- **Admin authentication**:
  - `GET /` redirects to `/admin`.
  - `/admin` and `/api/admin/*` sit behind **Cloudflare Access**, and the server independently verifies the Access JWT (`RS256` against `https://<CF_ACCESS_TEAM>.cloudflareaccess.com/cdn-cgi/access/certs`, checking `CF_ACCESS_AUD` and `ADMIN_EMAIL`).
- **Guest trip links**:
  - Each trip lives at `https://<your-domain>/<trip-slug>` with **no** Cloudflare sign-in required.
  - Trips can be either **password-protected** (10+ characters, async `scrypt`, per-IP rate-limited unlock, signed `HttpOnly` cookie bound to `password_version`) or **open link** (unguessable random slug acts as the invite link).
  - Trip invite URLs are generated dynamically from the domain you host on (`window.location.origin`), so there are no hardcoded hostnames.
- **Hardening**: Strict origin allowlist on mutating API calls, strict CSP & HSTS headers in production, SSRF-allowlisted listing preview photo fetcher, and localhost-only host guard in development.

---

## Prerequisites

- **Node.js `v22.13` or newer** (required for built-in `node:sqlite`)
- **A domain managed in Cloudflare** (for the recommended Cloudflare Tunnel + Cloudflare Access setup)
- **`cloudflared`** installed on the host machine (for Cloudflare Tunnel)
- *(Optional)* A **Google Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey) if you want the Stays extraction assistant

---

## Local Development

To run Cabin Trip Planner locally without Cloudflare Access:

```bash
git clone https://github.com/rebeccali/cabin-trip-planning.git
cd cabin-trip-planning
npm ci
cp .env.example .env
```

Edit `.env` for local development:

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3847
BASE_URL=http://127.0.0.1:3847
APP_SECRET=dev-local-secret
DEV_BYPASS_AUTH=true
```

Start both the API server (`127.0.0.1:3847`) and Vite dev server (`127.0.0.1:5173`):

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

> **Security note:** `DEV_BYPASS_AUTH=true` is only allowed when `NODE_ENV !== 'production'` and `BASE_URL` is `localhost` or `127.0.0.1`. The server refuses to start otherwise, and non-local `Host` headers are rejected with `403` in development to prevent DNS rebinding.

---

## Hosting on Your Own Domain

The examples below use `cabin.example.com` — replace it with your own domain or subdomain (for example, `trips.yourdomain.com`).

### 1. Clone and build

```bash
git clone https://github.com/rebeccali/cabin-trip-planning.git
cd cabin-trip-planning
node -v            # must be v22.13 or newer
npm ci
npm run build
npm test
mkdir -p data && chmod 700 data   # database holds contacts and Venmo handles
```

### 2. Create a Cloudflare Access application (for `/admin` only)

In **Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted**:

1. Under **Application domains**, add **two** path-scoped entries (do **not** add bare `/`, so guest trip links at `/<trip-slug>` stay accessible without a Cloudflare login):
   - `cabin.example.com` · Path `admin`
   - `cabin.example.com` · Path `api/admin`
2. Add an **Allow** policy matching your organizer email address.
3. Save the application and copy:
   - Your **Team domain** name (the `<team>` part of `https://<team>.cloudflareaccess.com`)
   - The **Application Audience (AUD) Tag**

### 3. Configure `.env`

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 32   # generate APP_SECRET
```

Edit `.env` with your domain and credentials:

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` |
| `HOST` | Yes | Keep `127.0.0.1` so only your tunnel/proxy reaches the app |
| `PORT` | No | Local port to listen on (default `3847`) |
| `BASE_URL` | Yes | Your public origin, e.g. `https://cabin.example.com` (sets `Secure` cookies and CSRF origin allowlist) |
| `ALLOWED_ORIGINS` | No | Comma-separated extra allowed origins for mutating API calls (not needed for `BASE_URL`) |
| `APP_SECRET` | Yes | 32+ character random secret (`openssl rand -hex 32`) used to sign cookies and encrypt admin-viewable trip passwords |
| `CF_ACCESS_TEAM` | Yes | Cloudflare Zero Trust team name (`<team>` in `<team>.cloudflareaccess.com`) |
| `CF_ACCESS_AUD` | Yes | Application Audience (AUD) tag from step 2 (comma-separated if multiple) |
| `ADMIN_EMAIL` | Yes | Email address allowed to access `/admin` and `/api/admin/*` |
| `DATA_DIR` | No | Directory for SQLite DB and daily backups (default `./data`) |
| `DB_PATH` | No | Explicit SQLite file path (default `<DATA_DIR>/cabin.sqlite`) |
| `GEMINI_API_KEY` | No | Optional Gemini API key for the Stays assistant |
| `GEMINI_MODEL` | No | Gemini model name (default `gemini-3.5-flash-lite`) |
| `SELF_UPDATE` | No | In-app admin **Update** button: enabled by default in production; set `0` to disable |
| `DEV_BYPASS_AUTH` | Yes | Must be `false` in production |

**Gemini cost tip**: With no billing linked to your Google AI Studio project, the free tier is never charged. If billing is linked, set a monthly spend cap at <https://aistudio.google.com/spend>.

### 4. Run Cabin Trip Planner as a background service

Keep the process running under a supervisor that restarts it on exit (this is also what powers the in-app **Update** button).

#### macOS (`launchd`)

1. Copy the template and replace `/path/to/cabin-trip-planning` and `com.example.cabin` with your install path and reverse-DNS label:

```bash
cp deploy/cabin.plist.example ~/Library/LaunchAgents/com.example.cabin.plist
# Edit ~/Library/LaunchAgents/com.example.cabin.plist with your actual paths & Node binary
launchctl load -w ~/Library/LaunchAgents/com.example.cabin.plist
curl -fsS http://127.0.0.1:3847/health
```

The plist sets `Umask 077` so logs and the SQLite database are readable only by your user. Secrets stay in `.env`, not in the plist. Note that a LaunchAgent runs while your macOS user is logged in.

Optional log rotation (replace `/path/to/cabin-trip-planning` and `YOUR_USER` first):

```bash
cp deploy/newsyslog-cabin.conf.example deploy/newsyslog-cabin.conf
# Edit deploy/newsyslog-cabin.conf
sudo cp deploy/newsyslog-cabin.conf /etc/newsyslog.d/cabin.conf
```

#### Linux (`systemd`)

1. Copy the template and replace `YOUR_USER`, `/path/to/cabin-trip-planning`, and `/usr/bin/node` (check `which node`) as needed:

```bash
cp deploy/cabin.service.example deploy/cabin.service
# Edit deploy/cabin.service
sudo cp deploy/cabin.service /etc/systemd/system/cabin.service
sudo systemctl daemon-reload
sudo systemctl enable --now cabin.service
curl -fsS http://127.0.0.1:3847/health
```

### 5. Route your domain with Cloudflare Tunnel

If you do not have a tunnel yet, create one with `cloudflared tunnel login` and `cloudflared tunnel create cabin`, then note its tunnel UUID.

Route DNS for your hostname:

```bash
cloudflared tunnel route dns <YOUR_TUNNEL_UUID> cabin.example.com
```

Add an ingress rule in `~/.cloudflared/config.yml` (see `deploy/cloudflared-config.example.yml`) **above** the final `- service: http_status:404` catch-all:

```yaml
  - hostname: cabin.example.com
    service: http://127.0.0.1:3847
```

Validate and restart `cloudflared`:

```bash
cloudflared tunnel ingress validate
# macOS:
launchctl kickstart -k gui/$(id -u)/com.cloudflare.cloudflared
# Linux (systemd):
# sudo systemctl restart cloudflared
```

> **Using another reverse proxy (Caddy, nginx, etc.)?** Proxy `https://cabin.example.com` to `http://127.0.0.1:3847` with SSE buffering disabled for `/api/trips/*/events`, and make sure Cloudflare Access (or another authenticating proxy supplying verified Cloudflare Access JWTs) protects `/admin` and `/api/admin/*`.

### 6. Verify your deployment

```bash
# 1. Server rejects a forged Access header (expect 401)
curl -i -H 'Cf-Access-Jwt-Assertion: x' http://127.0.0.1:3847/api/admin/trips

# 2. Cloudflare guards the admin API (expect 302 to Cloudflare Access login, or 403)
curl -i https://cabin.example.com/api/admin/trips
```

In a private browser window:

1. Visit `https://cabin.example.com/` → redirects to `/admin` → prompts for Cloudflare Access login.
2. Create a trip in `/admin`, copy the invite link, and open `https://cabin.example.com/<trip-slug>` → loads directly without Cloudflare login (prompting only for the trip password if one is set).

---

## Upgrading & Releases

Database schema additions and data migrations in `src/server/db.ts` run automatically and idempotently on startup, preserving existing trips, passwords, cookies, and data across upgrades.

### Option A: In-app Update button (admin only)

When signed in as admin in production (and `SELF_UPDATE` is not set to `0`), clicking **Update** in a trip header runs `git fetch`, performs a fast-forward-only merge from the tracked upstream branch, runs `npm ci` if `package.json` or `package-lock.json` changed, runs `npm run build`, and exits cleanly so `launchd` (`KeepAlive`) or `systemd` (`Restart=always`) starts the new build. It refuses to run if the checkout has local edits or diverged history.

### Option B: Manual upgrade

```bash
cd /path/to/cabin-trip-planning
git pull --ff-only
npm ci
npm run build
# Restart your service:
# macOS: launchctl kickstart -k gui/$(id -u)/com.example.cabin
# Linux: sudo systemctl restart cabin.service
```

---

## Backups & Tests

- **Online SQLite backup**: `sqlite3 data/cabin.sqlite ".backup data/cabin-backup.sqlite"`
- **Daily trip snapshots**: From a trip's start date until 3 days after its end date (server's local time), Cabin Trip Planner writes one JSON snapshot of the trip's state and expenses per day to `data/backups/<slug>/<YYYY-MM-DD>.json`. Existing daily files are never overwritten.
- **Typecheck**: `npm run typecheck`
- **Unit & API tests**: `npm test`
- **Mobile layout checks** (phones + iPad mini via Playwright): `npm run build && npm run test:mobile`
- **Full CI suite**: `npm run ci`
