# PepiLog

A responsive, privacy-first web application and self-contained Home Assistant Add-on for tracking peptide protocols, calculating reconstitution dosages, managing cold storage inventory, and rotating injection sites.

## Features

- **Reconstitution & Dose Calculator:** Real-time calculation of concentration (`mg/mL` and `mcg/mL`), draw volume (`mL`), U-100 syringe units (`IU`), and doses per vial, paired with a dynamic SVG insulin syringe (`0.3 mL`, `0.5 mL`, `1.0 mL`) and one-click **Save to Protocol**.
- **Active Protocols & Daily Checklist:** Recurring schedules (Daily, Twice Daily, Every Other Day, Specific Days of Week, or Cycling e.g., 5 days on / 2 days off), automatic vial inventory decrement, low-vial and `>28`-day reconstitution alerts, and **Custom Dose** overrides when logging.
- **Log Several Doses at Once:** Tap **Select doses** on Today's Doses: every dose still due today is ticked, so untick what you're not taking (or **Add extra dose** for an unscheduled one), then **Log N doses**. A short confirm sheet sets one shared injection site, the time, and shared notes, with optional per-dose amount changes. The site defaults to the least recently used zone that suits every selected dose's route (mixed SubQ + IM batches are limited to thigh, glute, and deltoid zones).
- **Skip or Defer Doses:** **Skip** on any pending dose opens a dialog to either **defer** it (in 1 or 3 hours, this evening, tomorrow, or a custom time up to 7 days ahead) or **skip** it with an optional reason. Deferred doses move to the chosen day's checklist and still count toward their original day when logged; skipped doses aren't deducted from the vial and don't count against adherence or the streak. Both can be undone.
- **Interactive Injection Site Body Map:** Front/Back anatomical SVG covering 4 abdomen quadrants, 4 zones per thigh, upper outer glutes, and deltoids — color-coded by recovery window (**Green** `>7d`, **Yellow** `3–7d`, **Red** `<72h`), with smart "Next Best Site" recommendations and inline body-map selection inside the Log Dose modal.
- **Cold Storage Inventory Manager:** Track lyophilized vials in **Freezer (`-20°C`)**, reconstituted vials and BAC water in **Fridge (`2–8°C`)**, and **Room Temp** supplies with lot numbers, vendor info, expiration alerts, quantity steppers, and one-click **Pull 1 → Fridge**.
- **Multi-User Local Profiles:** Separate protocols, logs, body map settings, and cold storage inventory per user profile.
- **Privacy-First Storage:** Stores data locally in `localStorage` (and optionally in Home Assistant's `/data/peptilog-state.json` when running as an add-on) with JSON backup export/import and CSV log export.

---

## Home Assistant Add-on Configuration Guide

The `peptilog/` directory in this repository is a self-contained Home Assistant Add-on with multi-architecture support (`aarch64`, `amd64`) and native **Home Assistant Ingress**.

### Installation

#### Option A: Local Add-on (Recommended for Private Repositories)

Because Home Assistant Supervisor cannot pull private GitHub repositories without public access, install PepiLog as a local add-on:

1. Copy the [`peptilog/`](./peptilog) folder from this repository into `/addons/peptilog` on your Home Assistant host (via the **Samba share**, **SSH & Web Terminal**, or **Studio Code Server** add-on):
   ```bash
   # Example via SSH on your Home Assistant host
   mkdir -p /addons/peptilog
   # Copy the contents of peptilog/ into /addons/peptilog
   ```
2. In Home Assistant, go to **Settings → Add-ons → Add-on Store**.
3. Click the three-dot menu (**⋮**) in the top-right corner and select **Check for updates** (or **Reload**).
4. Scroll to the **Local add-ons** section, click **PepiLog**, and select **Install**.

#### Option B: Custom Add-on Repository (Public Repository)

If the repository is public:

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store**.
2. Click the three-dot menu (**⋮**) → **Repositories**.
3. Add the repository URL:
   - Default branch: `https://github.com/JAC117/peptilog`
   - Specific branch: `https://github.com/JAC117/peptilog#ha-addon`
4. Refresh the Add-on Store, select **PepiLog**, and click **Install**.

---

### Add-on Configuration

Open the **PepiLog** add-on page and go to the **Configuration** tab:

```yaml
persist_on_server: true
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `persist_on_server` | `bool` | `true` | When `true`, PepiLog saves all user profiles, protocols, cold storage inventory, and logs to `/data/peptilog-state.json` inside the add-on's persistent volume. Data is automatically included in Home Assistant backups and stays synced across all devices on your local network. Set to `false` to keep data strictly inside each browser's `localStorage`. |

---

### Ingress, Sidebar & Optional Direct Port

1. **Sidebar / Ingress (Default):**
   - On the add-on's **Info** tab, enable **Start on boot**, **Watchdog**, and **Show in sidebar**.
   - Click **Start**, then click **Open Web UI** (or the **PepiLog** needle icon in your Home Assistant sidebar).
   - Ingress routes traffic securely through Home Assistant's authentication without exposing any extra ports.
2. **Optional Direct LAN Access:**
   - Under **Configuration → Network**, port `8099/tcp` is disabled (`null`) by default.
   - To access PepiLog directly at `http://<home-assistant-ip>:8099` outside of Ingress, enter `8099` (or your preferred host port) and restart the add-on.

---

### Backups & Updating the Add-on

- **Automatic Backups:** With `persist_on_server: true`, `/data/peptilog-state.json` is automatically captured whenever Home Assistant creates a full or partial backup of the PepiLog add-on.
- **Crash-Safe Storage:** Each save is flushed to disk before it replaces the previous file, and the previous good copy is kept as `/data/peptilog-state.json.bak`. If the state file is ever damaged (for example by a power cut), it is moved aside as `peptilog-state.json.corrupt-<timestamp>` and the backup is restored automatically.
- **Offline Changes:** If a save can't reach Home Assistant, PepiLog keeps the change on the device, shows a **Not synced** banner, and retries automatically (and when the app is reopened or the device comes back online), merging with changes made on other devices.
- **Manual Backups:** You can also export a full multi-user JSON backup or per-user CSV log directly from the **Data** modal inside the app.
- **Syncing App Changes into the Add-on:** After modifying source files in the root `src/` directory, run:
  ```bash
  ./scripts/sync-ha-addon.sh
  ```
  Then rebuild the add-on in Home Assistant (**PepiLog → Rebuild**).

---

## Local Web Development

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

### Tests

```bash
npm test             # type-check tests, then run unit + add-on server tests (Vitest)
npm run test:watch   # Vitest in watch mode
npm run test:e2e     # Playwright: multi-device sync against the real add-on server
```

- `tests/unit/` covers the sync conflict merge, `.ics` export, schedule helpers, and export filenames.
- `tests/server/` starts `peptilog/server.mjs` on a free port with a temporary `/data` directory and checks the `/api/download` and `/api/state` endpoints.
- `tests/e2e/` builds the app, serves it through the add-on server with empty state, and drives two browser contexts as separate devices. Install the browser once with `npx playwright install chromium`.

GitHub Actions (`.github/workflows/ci.yml`) runs the add-on sync check, lint, `npm test`, the build, the Playwright suite, and an add-on Docker image build with a health-check smoke test on every push and pull request.

---

## Disclaimer

PepiLog is for personal record-keeping and educational calculation purposes only and does not constitute medical advice, diagnosis, or treatment. Always consult a qualified healthcare professional.
