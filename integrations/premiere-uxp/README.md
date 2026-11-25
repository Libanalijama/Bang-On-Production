# Bang On Studio — Adobe Premiere Pro UXP Plugin

Official UXP panel integration (built on Adobe's Premiere Pro 25+ UXP API, avoiding legacy ExtendScript or fragile UI automation).

## Capabilities
- Imports Bang On Studio review comments (`GET /api/versions/:versionId/premiere-markers`) directly onto the active Premiere Pro sequence as timecode-accurate `MarkerCollection` comments with duration ranges.
- Note on proxy workflows: Premiere Pro exports from full-resolution NAS masters by default even when timeline proxies are toggled on; keep `Use Proxies` unchecked for final master delivery and checked only for rapid review cuts.

## Loading in Premiere Pro
1. Open **Adobe UXP Developer Tool**.
2. Click **Add Plugin** → select `integrations/premiere-uxp/manifest.json`.
3. Click **Load** while Premiere Pro 25+ is running.
4. Paste your Bang On API URL, session token, and Video Version ID, then click **Import Review Notes as Sequence Markers**.
