# PeptiLog Home Assistant Add-on

A privacy-first web application for tracking peptide protocols, calculating reconstitution dosages with a visual U-100 syringe aid, rotating injection sites on an interactive anatomical body map, and managing multiple local user profiles.

## Installation

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store**.
2. Click the three-dot menu (**⋮**) in the top right and select **Repositories**.
3. Add this repository URL:
   ```text
   https://github.com/JAC117/peptilog
   ```
4. Refresh the Add-on Store, select **PeptiLog**, and click **Install**.
5. Start the add-on and enable **Show in sidebar** to open PeptiLog directly via Home Assistant Ingress.

## Configuration

| Option | Default | Description |
| --- | --- | --- |
| `persist_on_server` | `true` | Stores user profiles, protocols, and logs in `/data/peptilog-state.json` so data is included in Home Assistant backups and stays synced across devices on your local network. Set to `false` to keep data strictly in each browser's `localStorage`. |

## Network Access

- **Home Assistant Ingress** is enabled by default on internal port `8099` (no exposed port required).
- If you want direct LAN access outside Ingress, assign a host port under **Network** (`8099/tcp`) in the add-on configuration.

## Disclaimer

PeptiLog is for personal record-keeping and educational calculation purposes only and does not constitute medical advice, diagnosis, or treatment.
