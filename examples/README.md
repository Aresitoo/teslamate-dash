# Self-Hosted TeslaMate Dash + Charge Planner & BMS Calibration

[Leer en español](README.es.md)

This folder has everything I use to run my custom `teslamate-dash` setup with the solar Charge Planner, LFP BMS calibration tracker, mobile PWA bottom bar, and optional Home Assistant automation.

Nothing here contains keys, tokens, LAN IPs, or car data. Fill in your own values using `.env.example`.

## What is included

- `docker-compose.dash.yml` : Drop-in `dash` service for an existing TeslaMate Compose stack.
- `.env.example` : All environment variables and Home Assistant entity placeholders.
- `econ/*.example.json` : Clean starter JSON files for `./econ/` so the UI renders right away.
- `scripts/update_teslamate_solar.example.py` : 5-minute sync from Home Assistant to `econ/solar.json`.
- `scripts/update_teslamate_economics.example.py` : Hourly sync from TeslaMate Postgres + HA fuel price to `econ/economics.json`.
- `home-assistant/automations.example.yaml` : Webhook receiver (`Accept` / `Pause` / `Resume` / `Cancel`) and a 15-minute tariff-aware solar/grid guard with a 20-minute cooldown.
- `AI_SETUP_PROMPT.md` : Ready-to-paste prompt if you want an AI coding agent to map your own sensors and configure the stack for you.

## Option A: Dashboard only (5 minutes)

If you only want the UI (Telemetry, Economics, Insights, mobile layout, map, trip view) without Home Assistant control:

1. Clone this branch next to your TeslaMate stack (or copy the `dash` block into your existing `docker-compose.yml`):
   ```bash
   git clone -b areslab-prod https://github.com/Aresitoo/teslamate-dash.git
   ```
2. Add the service from `examples/docker-compose.dash.yml` into your TeslaMate `docker-compose.yml` (adjust `build.context` to point at the cloned repo folder).
3. Create `./econ/` next to your `docker-compose.yml` and copy the starter files:
   ```bash
   mkdir -p ./econ
   cp examples/econ/bms_config.example.json ./econ/bms_config.json
   cp examples/econ/economics.example.json ./econ/economics.json
   cp examples/econ/solar.example.json ./econ/solar.json
   ```
4. Build and start the container:
   ```bash
   docker compose up -d --build dash
   ```
5. Open `http://<your-server-ip>:4001/` (or `http://<your-server-ip>:4001/?view=charge` for the Charge Planner).

On phone screens, the bottom bar gives you `Dashboard`, `Charge`, and `Map`. You can install it to your home screen from Chrome/Safari as a PWA.

## Prerequisites for Option B (Full Charge Planner)

Option A (dashboard only) only needs **TeslaMate + Docker**.

For Option B (automatic scheduling, solar/tariff pause/resume, and BMS calibration), you also need:

- **A controllable EV charger in Home Assistant** (for example V2C Trydan, Wallbox, OpenEVSE, or similar) exposing charge power (`W`), pause/resume, and ideally dynamic solar mode and max amps. Without one, the planner still shows proposals but cannot start, pause, or stop charging.
- **A way to control the car's charge limit from Home Assistant**, for example **Tesla BLE** (local and free, no API cost), Tesla Fleet API, or Tessie. Sentry mode status is optional but improves drain projections.
- **Grid & PV sensors in Home Assistant** (main grid clamp + solar inverter + optional Solcast forecast).

## Option B: Full Charge Planner + BMS Calibration

To drive the live planner, solar estimates, tariff math, and pause/resume guard, connect three extra pieces:

1. **Copy and edit `.env`**
   ```bash
   cp examples/.env.example .env
   ```
   Fill in your TeslaMate DB credentials, Home Assistant URL + long-lived token, and entity IDs.

2. **Check whether your grid clamp includes the EV circuit**
   If your main clamp (for example, a Shelly EM) does not measure the EV breaker, keep `HA_GRID_INCLUDES_EV=false`. Both `update_teslamate_solar.example.py` and the Home Assistant guard add your EVSE charge power to the clamp reading so the dashboard and pause logic see true grid import.

3. **Schedule the sync scripts on your host**
   ```cron
   */5 * * * * ENV_FILE=/opt/stacks/teslamate/.env /usr/bin/python3 /opt/stacks/teslamate/scripts/update_teslamate_solar.py
   15 * * * * ENV_FILE=/opt/stacks/teslamate/.env /usr/bin/python3 /opt/stacks/teslamate/scripts/update_teslamate_economics.py
   ```
   Adapt the Solcast daily forecast block in `update_teslamate_solar.example.py` to match the attribute names of your solar forecast integration. Each item in `forecasts` uses:
   ```json
   {
     "date": "2026-12-25",
     "day_name": "Fri",
     "kwh": 18.1,
     "peak_hours_kwh": 16.5,
     "condition": "sunny",
     "actual_kwh": 0
   }
   ```

4. **Add the Home Assistant automations**
   Paste `examples/home-assistant/automations.example.yaml` into your `automations.yaml`, replace every `<REPLACE_...>` entity ID, and reload automations. Set `HA_WEBHOOK_URL` in your `dash` container to `http://<ha-ip>:8123/api/webhook/teslamate_bms_schedule`.

## How the planner logic works

- **100% BMS calibration:** Tracks days since the last deep discharge (`<= 20%`) and last `100%` charge. When you pick `100%`, it prefers a day after the battery drifts close to your `deep_soc_target` (default `20%`), ideally on a sunny weekend or Spanish holiday (`P3` all day).
- **Partial top-ups (50% to 90%):** Skips the `20%` deep-drain penalty and picks the soonest good sunny/valley window instead.
- **Dynamic solar window (`solarWindow`):** Uses NOAA sunrise/sunset math (`sunrise + 2.5h` to `sunset - 30m`) instead of fixed hours. Edit `latDeg` and `lonDeg` in `src/bms.go` for your own location.
- **Early solar kickoff & auto-rollover:** In Home Assistant, an active partial plan starts early if strong export (`< -1200 W`, or PV `> 1900 W` and export `< -800 W`) holds for 5 minutes on the planned day. If sunset hits below `target_soc`, the plan rolls forward by 1 day to finish the next morning.
- **Solar & grid guard:** During `P1`/`P2`, pauses if true grid import exceeds your break-even threshold (`650 W` on `P1`, `900 W` on `P2`) or PV drops below `600 W`. Resumes when exporting cleanly (`< -1200 W`, or PV `> 1900 W` and export `< -800 W`), with a 20-minute cooldown to avoid relay flapping.
- **Departure limit reset:** Optional HA rule resets the charge limit back to `50%` 15 seconds after unplugging (while still in BLE range) when no scheduled plan is active.
- **Spanish holidays & tariffs:** Default scoring includes Spain 2.0TD periods (`P1`/`P2`/`P3`) plus fixed national holidays and Good Friday (`Viernes Santo`). If you live elsewhere, edit `isSpanishHoliday()` and `daytimeGridRate()` in `src/bms.go`.
- **Stale-session guard:** The Live Pane ignores any `end_date IS NULL` row in `charging_processes` if a newer session exists or no sample arrived in the last 30 minutes.
- **Weekly advisor (optional):** A lightweight Sunday cron can compare real AC efficiency, house base load, and plan-vs-actual cost using a cheap/free model (starting in `suggest` mode for 3 weeks before graduating to clamped `auto_safe` tweaks).

## Quick verification

After starting `dash`, check all four endpoints return `HTTP 200`:

```bash
curl -sf http://127.0.0.1:4001/api/summary | head -c 200
curl -sf http://127.0.0.1:4001/api/economics | head -c 200
curl -sf 'http://127.0.0.1:4001/api/calibration?target_soc=60' | head -c 200
curl -sf http://127.0.0.1:4001/api/bms-live | head -c 200
```

## Set it up with an AI assistant

If you use Claude, ChatGPT, OpenCode, or Antigravity, open [AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md), paste the prompt into your agent, and let it inspect your TeslaMate compose file and Home Assistant entities before generating your config.
