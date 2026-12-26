# Setup Prompt for an AI Assistant (Claude, ChatGPT, OpenCode, Antigravity)

Copy and paste the block below into your coding agent with access to your server and Home Assistant:

---

```text
Set up the custom TeslaMate Dash (including the Charge Planner and BMS calibration view)
from the `areslab-prod` branch of https://github.com/Aresitoo/teslamate-dash.

Follow these steps and ask me for confirmation before editing any files, containers, or HA automations:

1. Inspect my existing TeslaMate `docker-compose.yml` to find the database service name,
   database credentials variable names, Docker network, and host timezone.
2. Add the `dash` service from `examples/docker-compose.dash.yml` (port 4001, volume `./econ:/econ:rw`).
3. Create `./econ/` and copy `examples/econ/*.example.json` without the `.example` suffix.
4. First check my prerequisites and tell me if anything is missing:
   - Do I have a controllable EV charger (EVSE) in Home Assistant (e.g. V2C Trydan, Wallbox, OpenEVSE) with pause/resume and power (W)? If not, set up Option A (read-only dashboard) or planner-proposals only.
   - Do I have a way to set the Tesla charge limit from Home Assistant (e.g. Tesla BLE, Tesla Fleet API, or Tessie)? If not, skip automated charge-limit actions and tell me.
5. Discover my Home Assistant entities for:
   - Solar PV power (W) and daily Solcast forecast sensors (if installed)
   - Main grid clamp power (W): verify empirically whether it includes or excludes the EV circuit
   - Weather forecast entity (e.g. AEMET or Met.no)
   - Electricity tariff sensor (hourly price + P1/P2/P3 period attribute, if applicable)
   - EVSE charger power (W), pause switch, charging/connected binary sensors, profile select, intensity number
   - Car charge limit number and sentry mode switch (via Tesla BLE, Fleet API, or Tessie)
   - Optional: fuel price sensor for the Economics tab
6. Show me the entity mapping and confirm it with me before writing `.env` or scripts.
7. Adapt `examples/scripts/update_teslamate_solar.example.py` and
   `examples/scripts/update_teslamate_economics.example.py` to my entities, and propose cron entries
   (every 5 min for solar.json, hourly for economics.json).
8. Adapt `examples/home-assistant/automations.example.yaml` with my confirmed entity IDs and propose
   adding it to Home Assistant. Make sure the automation includes:
   - True grid import (adding EV power if my grid clamp excludes the EV breaker), checking `pause_session == 'off'` and `charge_power > 50 W` instead of trusting a sticky charging binary sensor, and a 20-minute cooldown to avoid relay flapping.
   - Dynamic solar window in `src/bms.go` (`latDeg`/`lonDeg` set to my location for `sunrise + 2.5h` to `sunset - 30m`).
   - Early solar kickoff on the planned day if export `< -1200 W` (or PV `> 1900 W` and export `< -800 W`) holds for 5 minutes.
   - Auto-rollover (`+1 day`) when an Auto partial plan reaches sunset below `target_soc - 1.5`, plus optional departure limit reset (`50%` 15s after unplugging when no plan is active).
9. Optional: if I give you a Telegram bot token, chat ID, and topic ID, wire lifecycle notifications
   (Planned, Started, Paused, Resumed, Completed, Cancelled) with deep links to
   `/?view=charge` and `/?view=charge&pane=session`.
10. Build and start the `dash` container, wait ~5 seconds, and verify HTTP 200 on:
   - `/api/summary`
   - `/api/economics`
   - `/api/calibration?target_soc=60`
   - `/api/bms-live`
11. Summarize what you changed and note anything you did not verify.
```
