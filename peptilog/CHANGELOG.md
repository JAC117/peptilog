# Changelog

## 1.0.1

- Added `ingress_only` security option (enabled by default) restricting access to Home Assistant Ingress and local healthchecks.
- Hardened `server.mjs` with malformed-URL error handling, strict path-traversal boundaries, PID 1 `SIGTERM`/`SIGINT` graceful shutdown, serialized atomic state writes, and revision-based optimistic concurrency (`409 Conflict`).
- Separated per-device UI preferences (`theme`, `activeUserId`) from synced `/data/peptilog-state.json` user profiles, added first-boot seeding and tab-focus re-sync, and updated UI storage indicators via `/api/health`.
- Bundled self-hosted `Inter` and `JetBrains Mono` variable fonts for 100% offline/air-gapped operation.
- Dropped unsupported 32-bit `armv7` musl target, added Supervisor `watchdog` and Docker `HEALTHCHECK`, and added Add-on Store icons.

## 1.0.0

- Initial self-contained Home Assistant Add-on release.
- Home Assistant Ingress support (`panel_icon: mdi:needle`) with relative Vite asset paths.
- Optional `/data/peptilog-state.json` server-side persistence included in Home Assistant backups.
- Multi-user profiles, reconstitution calculator with visual SVG syringe, custom dose logging, interactive body map (4 abdomen quadrants, 4 zones per thigh, glutes, deltoids), and adherence calendar heatmap.
