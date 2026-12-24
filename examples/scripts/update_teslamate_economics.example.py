#!/usr/bin/env python3
"""
Minimal env-driven template to write <ECON_DIR>/economics.json for the Economics tab.
Reads lifetime totals from the TeslaMate Postgres container and live fuel price from HA.
"""

import datetime
import json
import os
import subprocess
import urllib.request
from pathlib import Path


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
ECON_DIR = Path(ENV.get("ECON_DIR", "./econ"))
TARGET = ECON_DIR / "economics.json"


def query_teslamate() -> tuple[float, float, int, float]:
    container = ENV.get("TESLAMATE_DB_CONTAINER", "teslamate-database-1")
    user = ENV.get("DATABASE_USER", "teslamate")
    db = ENV.get("DATABASE_NAME", "teslamate")
    sql = (
        "SELECT COALESCE(sum(cost),0)::float8, "
        "COALESCE(sum(charge_energy_added),0)::float8, "
        "count(*), (SELECT max(odometer)::float8 FROM positions) "
        "FROM charging_processes;"
    )
    out = subprocess.check_output(
        ["docker", "exec", container, "psql", "-U", user, "-d", db, "-t", "-A", "-c", sql],
        timeout=10,
    ).decode().strip()
    cost, energy, sessions, odo = out.split("|")
    return round(float(cost), 2), round(float(energy), 2), int(sessions), round(float(odo), 2)


def fetch_fuel_price() -> tuple[float, str, str]:
    ha_url = ENV["HA_URL"].rstrip("/")
    token = ENV["HA_TOKEN"]
    sensor = ENV["HA_FUEL_PRICE_SENSOR"]
    req = urllib.request.Request(
        f"{ha_url}/api/states/{sensor}",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    price = float(data["state"])
    updated = (data.get("attributes") or {}).get("date") or data.get("last_updated") or ""
    return price, "live", updated


def main() -> None:
    cost, energy, sessions, odo = query_teslamate()
    fuel_price, src, fuel_updated = fetch_fuel_price()

    payload = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "price_source": src,
        "fuel_price_gasolina_95": round(fuel_price, 3),
        "fuel_price_updated_at": fuel_updated,
        "odometer_km": odo,
        "lifetime_charging_cost_eur": cost,
        "lifetime_energy_added_kwh": energy,
        "lifetime_charging_sessions": sessions,
        "currency": "EUR",
        "baselines": {"compact": 4.5, "saloon": 6.0, "suv": 7.5},
        "default_baseline": "saloon",
        "vehicle": {
            "gross_price": float(ENV.get("VEHICLE_GROSS_PRICE", 0)),
            "grants": float(ENV.get("VEHICLE_GRANTS", 0)),
            "net_price": float(ENV.get("VEHICLE_NET_PRICE", 0)),
        },
    }
    ECON_DIR.mkdir(parents=True, exist_ok=True)
    tmp = TARGET.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp.replace(TARGET)


if __name__ == "__main__":
    main()
