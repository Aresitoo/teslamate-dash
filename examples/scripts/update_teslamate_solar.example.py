#!/usr/bin/env python3
"""
Minimal env-driven template to sync Solcast forecasts, tariff, live PV/grid,
and EVSE state from Home Assistant into <ECON_DIR>/solar.json every 5 minutes.

Copy to /opt/stacks/teslamate/scripts/update_teslamate_solar.py and set .env values.
"""

import datetime
import json
import os
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo


def load_env(path: str = ".env") -> dict:
    env = dict(os.environ)
    p = Path(path)
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env.setdefault(k.strip(), v.strip().strip("\"'"))
    return env


ENV = load_env(os.environ.get("ENV_FILE", ".env"))
HA_URL = ENV["HA_URL"].rstrip("/")
HA_TOKEN = ENV["HA_TOKEN"]
ECON_DIR = Path(ENV.get("ECON_DIR", "./econ"))
TARGET = ECON_DIR / "solar.json"
TZ = ZoneInfo(ENV.get("TZ", "Europe/Madrid"))


def ha_state(entity_id: str) -> dict:
    req = urllib.request.Request(
        f"{HA_URL}/api/states/{entity_id}",
        headers={"Authorization": f"Bearer {HA_TOKEN}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        return json.loads(resp.read().decode("utf-8"))


def to_float(val, default=0.0) -> float:
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def main() -> None:
    prev = json.loads(TARGET.read_text(encoding="utf-8")) if TARGET.exists() else {}
    pv_w = to_float(ha_state(ENV["HA_PV_POWER_W"]).get("state"))
    grid_w = to_float(ha_state(ENV["HA_GRID_IMPORT_W"]).get("state"))
    ev_w = to_float(ha_state(ENV["HA_EVSE_POWER_W"]).get("state"))

    if ENV.get("HA_GRID_INCLUDES_EV", "false").lower() != "true":
        grid_w += ev_w

    tariff_st = ha_state(ENV["HA_TARIFF_SENSOR"])
    tariff_attrs = tariff_st.get("attributes") or {}

    paused = ha_state(ENV["HA_EVSE_PAUSE_SWITCH"]).get("state") == "on"
    charging_bin = ha_state(ENV["HA_EVSE_CHARGING_BIN"]).get("state") == "on"
    # Guard against chargers whose binary charging flag stays on at 0 W
    actually_charging = charging_bin and (not paused) and ev_w > 50

    out = {
        "updated_at": datetime.datetime.now(TZ).isoformat(timespec="seconds"),
        "source": "home_assistant",
        "live": {
            "grid_w": round(grid_w, 1),
            "pv_w": round(pv_w, 1),
            "home_base_w": round(max(0.0, pv_w + grid_w - ev_w), 1),
        },
        "tariff": {
            "current_price": to_float(tariff_st.get("state"), prev.get("tariff", {}).get("current_price", 0.10)),
            "current_period": tariff_attrs.get("Period", "P3"),
            "p1_peak": to_float(ENV.get("TARIFF_P1_PEAK"), 0.171),
            "p2_flat": to_float(ENV.get("TARIFF_P2_FLAT"), 0.104),
            "p3_valley": to_float(ENV.get("TARIFF_P3_VALLEY"), 0.080),
            "hourly_prices": prev.get("tariff", {}).get("hourly_prices", [0.08] * 24),
        },
        "v2c": {
            "profile": ha_state(ENV["HA_EVSE_DYNAMIC_SELECT"]).get("state", "FV + Min"),
            "paused": paused,
            "connected": ha_state(ENV["HA_EVSE_CONNECTED_BIN"]).get("state") == "on",
            "charging": actually_charging,
            "max_intensity_a": int(to_float(ha_state(ENV["HA_EVSE_INTENSITY_NUM"]).get("state"), 29)),
            "car_charge_limit": int(to_float(ha_state(ENV["HA_CAR_CHARGE_LIMIT"]).get("state"), 80)),
            "sentry_mode": ha_state(ENV["HA_CAR_SENTRY_SWITCH"]).get("state") == "on",
        },
        # Adapt this block to your Solcast sensor attributes
        "forecasts": prev.get("forecasts", []),
    }

    ECON_DIR.mkdir(parents=True, exist_ok=True)
    tmp = TARGET.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(out, indent=2), encoding="utf-8")
    tmp.replace(TARGET)


if __name__ == "__main__":
    main()
