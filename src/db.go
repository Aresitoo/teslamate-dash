package main

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type DB struct {
	pool  *pgxpool.Pool
	units string
}

// openDB opens a connection pool and forces every session into read-only mode
// as defense in depth. You should still point it at a read-only role (see README).
func openDB(cfg Config) (*DB, error) {
	pcfg, err := pgxpool.ParseConfig(cfg.DSN())
	if err != nil {
		return nil, fmt.Errorf("parse dsn: %w", err)
	}
	if pcfg.ConnConfig.RuntimeParams == nil {
		pcfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	pcfg.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	pcfg.ConnConfig.RuntimeParams["application_name"] = "teslamate-dash"
	pcfg.MaxConns = 4

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, pcfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &DB{pool: pool, units: cfg.Units}, nil
}

func (d *DB) Close() { d.pool.Close() }

// checkSchema verifies the TeslaMate tables we read actually exist, so a
// misconfigured DB fails loudly at startup instead of mid-request.
func (d *DB) checkSchema(ctx context.Context) error {
	required := []string{"drives", "positions", "charging_processes", "charges", "addresses", "geofences", "cars"}
	var missing []string
	for _, t := range required {
		var reg *string
		if err := d.pool.QueryRow(ctx, "SELECT to_regclass($1)", "public."+t).Scan(&reg); err != nil {
			return err
		}
		if reg == nil {
			missing = append(missing, t)
		}
	}
	if len(missing) > 0 {
		return fmt.Errorf("missing expected TeslaMate tables: %s", strings.Join(missing, ", "))
	}
	return nil
}

func (d *DB) Cars(ctx context.Context) ([]Car, error) {
	rows, err := d.pool.Query(ctx, `SELECT id, COALESCE(name,''), COALESCE(model,'') FROM cars ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Car
	for rows.Next() {
		var c Car
		if err := rows.Scan(&c.ID, &c.Name, &c.Model); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// ---- summary ----------------------------------------------------------------

func (d *DB) Summary(ctx context.Context, r Range) (Summary, error) {
	from, to := r.From, r.To
	if r.AllTime {
		first, err := d.firstActivityDate(ctx, r.CarID)
		if err != nil {
			return Summary{}, err
		}
		if !first.IsZero() && first.After(from) {
			from = first
		}
	}

	var s Summary
	s.Sparklines = Sparklines{
		Distance:   make([]float64, sparkBuckets),
		Drives:     make([]float64, sparkBuckets),
		Energy:     make([]float64, sparkBuckets),
		Efficiency: make([]float64, sparkBuckets),
	}

	// Drives: bucketed distance and count over the window.
	const qDrives = `
SELECT width_bucket(extract(epoch FROM start_date)::float8, $1, $2, $3),
       COALESCE(sum(distance),0)::float8, count(*)
FROM drives
WHERE start_date >= $4 AND start_date < $5 AND ($6::int IS NULL OR car_id = $6)
GROUP BY 1`
	rows, err := d.pool.Query(ctx, qDrives,
		float64(from.Unix()), float64(to.Unix()), sparkBuckets, from, to, r.CarID)
	if err != nil {
		return s, err
	}
	for rows.Next() {
		var b, n int
		var dist float64
		if err := rows.Scan(&b, &dist, &n); err != nil {
			rows.Close()
			return s, err
		}
		s.DistanceKm += dist
		s.Drives += n
		if i := clampBucket(b); i >= 0 {
			s.Sparklines.Distance[i] += dist
			s.Sparklines.Drives[i] += float64(n)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return s, err
	}

	// Charging: bucketed energy, session count and cost.
	const qCharges = `
SELECT width_bucket(extract(epoch FROM start_date)::float8, $1, $2, $3),
       COALESCE(sum(charge_energy_added),0)::float8, count(*),
       COALESCE(sum(cost),0)::float8
FROM charging_processes
WHERE start_date >= $4 AND start_date < $5 AND ($6::int IS NULL OR car_id = $6)
GROUP BY 1`
	rows, err = d.pool.Query(ctx, qCharges,
		float64(from.Unix()), float64(to.Unix()), sparkBuckets, from, to, r.CarID)
	if err != nil {
		return s, err
	}
	for rows.Next() {
		var b, n int
		var kwh, cost float64
		if err := rows.Scan(&b, &kwh, &n, &cost); err != nil {
			rows.Close()
			return s, err
		}
		s.EnergyKWh += kwh
		s.Sessions += n
		s.CostEur += cost
		if i := clampBucket(b); i >= 0 {
			s.Sparklines.Energy[i] += kwh
		}
	}
	s.CostEur = math.Round(s.CostEur*100) / 100
	rows.Close()
	if err := rows.Err(); err != nil {
		return s, err
	}

	s.EfficiencyWhKm = efficiencyWhKm(s.EnergyKWh, s.DistanceKm)
	for i := 0; i < sparkBuckets; i++ {
		s.Sparklines.Efficiency[i] = efficiencyWhKm(s.Sparklines.Energy[i], s.Sparklines.Distance[i])
	}

	// Prior period of equal length, for the KPI deltas. Meaningless for all-time.
	if !r.AllTime {
		prevFrom, prevTo := from.Add(-to.Sub(from)), from
		const qPrev = `
SELECT
 (SELECT COALESCE(sum(distance),0)::float8 FROM drives
   WHERE start_date >= $1 AND start_date < $2 AND ($3::int IS NULL OR car_id = $3)),
 (SELECT count(*) FROM drives
   WHERE start_date >= $1 AND start_date < $2 AND ($3::int IS NULL OR car_id = $3)),
 (SELECT COALESCE(sum(charge_energy_added),0)::float8 FROM charging_processes
   WHERE start_date >= $1 AND start_date < $2 AND ($3::int IS NULL OR car_id = $3))`
		var pDist, pKwh float64
		var pDrives int
		if err := d.pool.QueryRow(ctx, qPrev, prevFrom, prevTo, r.CarID).Scan(&pDist, &pDrives, &pKwh); err != nil {
			return s, err
		}
		s.Deltas = &Deltas{
			DistanceKm:     s.DistanceKm - pDist,
			Drives:         s.Drives - pDrives,
			EnergyKWh:      s.EnergyKWh - pKwh,
			EfficiencyWhKm: s.EfficiencyWhKm - efficiencyWhKm(pKwh, pDist),
		}
	}
	return s, nil
}

func clampBucket(b int) int {
	if b < 1 {
		return 0
	}
	if b > sparkBuckets {
		return sparkBuckets - 1
	}
	return b - 1
}

func (d *DB) firstActivityDate(ctx context.Context, carID *int) (time.Time, error) {
	var first *time.Time
	err := d.pool.QueryRow(ctx, `
SELECT LEAST(
 (SELECT min(start_date) FROM drives WHERE $1::int IS NULL OR car_id = $1),
 (SELECT min(start_date) FROM charging_processes WHERE $1::int IS NULL OR car_id = $1))`,
		carID).Scan(&first)
	if err != nil || first == nil {
		return time.Time{}, err
	}
	return *first, nil
}

// ---- activities ---------------------------------------------------------------

func (d *DB) Activities(ctx context.Context, r Range, limit int, before time.Time) ([]Activity, error) {
	if before.IsZero() {
		before = r.To
	}
	drives, driveIDs, err := d.driveFeed(ctx, r, limit, before, nil)
	if err != nil {
		return nil, err
	}
	charges, err := d.chargeFeed(ctx, r, limit, before, nil)
	if err != nil {
		return nil, err
	}
	out := mergeFeeds(drives, charges, limit)

	// Only fetch traces for drives that survived the merge.
	need := make([]int, 0, len(out))
	for _, a := range out {
		if a.Kind == "drive" {
			need = append(need, driveIDs[a.ID])
		}
	}
	if len(need) > 0 {
		traces, err := d.traces(ctx, need)
		if err != nil {
			return nil, err
		}
		for i := range out {
			if out[i].Kind == "drive" {
				out[i].Coords = traces[driveIDs[out[i].ID]]
			}
		}
	}
	return out, nil
}

func (d *DB) driveFeed(ctx context.Context, r Range, limit int, before time.Time, onlyID *int) ([]Activity, map[string]int, error) {
	// Drive energy is TeslaMate's convention: ideal-range delta × car
	// efficiency (kWh/km). SoC comes from the boundary position rows.
	const q = `
SELECT d.id, d.start_date, COALESCE(d.distance,0)::float8, COALESCE(d.duration_min,0),
       COALESCE(d.speed_max,0)::float8,
       COALESCE(sg.name, sa.city, sa.name, 'Unknown'),
       COALESCE(eg.name, ea.city, ea.name, 'Unknown'),
       COALESCE(sp.battery_level, 0), COALESCE(ep.battery_level, 0),
       (GREATEST(0, COALESCE(d.start_ideal_range_km - d.end_ideal_range_km, 0)) * COALESCE(cr.efficiency, 0))::float8,
       COALESCE(d.ascent,0)::int, COALESCE(d.descent,0)::int,
       d.outside_temp_avg::float8
FROM drives d
LEFT JOIN geofences sg ON sg.id = d.start_geofence_id
LEFT JOIN geofences eg ON eg.id = d.end_geofence_id
LEFT JOIN addresses sa ON sa.id = d.start_address_id
LEFT JOIN addresses ea ON ea.id = d.end_address_id
LEFT JOIN positions sp ON sp.id = d.start_position_id
LEFT JOIN positions ep ON ep.id = d.end_position_id
LEFT JOIN cars cr ON cr.id = d.car_id
WHERE d.start_date >= $1 AND d.start_date < $2
  AND ($3::int IS NULL OR d.car_id = $3)
  AND d.start_date < $4
  AND ($6::bigint IS NULL OR d.id = $6)
ORDER BY d.start_date DESC
LIMIT $5`
	rows, err := d.pool.Query(ctx, q, r.From, r.To, r.CarID, before, limit, onlyID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var out []Activity
	ids := map[string]int{}
	for rows.Next() {
		var id, durMin, socStart, socEnd, ascent, descent int
		var start time.Time
		var km, speedMax, kwh float64
		var outsideTemp *float64
		var from, to string
		if err := rows.Scan(&id, &start, &km, &durMin, &speedMax, &from, &to,
			&socStart, &socEnd, &kwh, &ascent, &descent, &outsideTemp); err != nil {
			return nil, nil, err
		}
		aid := fmt.Sprintf("d%d", id)
		ids[aid] = id
		act := Activity{
			ID: aid, Kind: "drive",
			Title: from + " → " + to,
			Sub:   fmtDriveSub(durMin, speedMax, d.units),
			Right: fmtDistance(km, d.units),
			Date:  start, Km: km,
			DurMin: durMin, SocStart: socStart, SocEnd: socEnd,
			KWh: math.Round(kwh*10) / 10, AvgKmh: avgSpeedKmh(km, durMin), MaxKmh: speedMax,
			EffWhKm: efficiencyWhKm(kwh, km),
			Ascent:  &ascent, Descent: &descent, OutsideTemp: outsideTemp,
		}
		out = append(out, act)
	}
	return out, ids, rows.Err()
}

func (d *DB) chargeFeed(ctx context.Context, r Range, limit int, before time.Time, onlyID *int) ([]Activity, error) {
	const q = `
SELECT c.id, c.start_date, COALESCE(c.charge_energy_added,0)::float8, COALESCE(c.duration_min,0),
       COALESCE(c.start_battery_level,0), COALESCE(c.end_battery_level,0),
       EXISTS(SELECT 1 FROM charges ch WHERE ch.charging_process_id = c.id AND ch.fast_charger_present) AS fast,
       COALESCE((SELECT max(ch.charger_power) FROM charges ch WHERE ch.charging_process_id = c.id), 0)::float8 AS peak,
       g.name, a.name, a.city,
       COALESCE(p.longitude, g.longitude, a.longitude, 0)::float8,
       COALESCE(p.latitude, g.latitude, a.latitude, 0)::float8,
       c.cost::float8,
       c.outside_temp_avg::float8
FROM charging_processes c
LEFT JOIN geofences g ON g.id = c.geofence_id
LEFT JOIN addresses a ON a.id = c.address_id
LEFT JOIN positions p ON p.id = c.position_id
WHERE c.start_date >= $1 AND c.start_date < $2
  AND ($3::int IS NULL OR c.car_id = $3)
  AND c.start_date < $4
  AND ($6::bigint IS NULL OR c.id = $6)
ORDER BY c.start_date DESC
LIMIT $5`
	rows, err := d.pool.Query(ctx, q, r.From, r.To, r.CarID, before, limit, onlyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Activity
	for rows.Next() {
		var id, durMin, socStart, socEnd int
		var start time.Time
		var kwh, peakKw, lng, lat float64
		var fast bool
		var geofence, addrName, city *string
		var cost, outsideTemp *float64
		if err := rows.Scan(&id, &start, &kwh, &durMin, &socStart, &socEnd, &fast, &peakKw,
			&geofence, &addrName, &city, &lng, &lat, &cost, &outsideTemp); err != nil {
			return nil, err
		}
		category, title := classifyCharge(fast, geofence, addrName, city)

		var costVal *float64
		var costState string
		if cost != nil {
			if *cost > 0 {
				costState = "paid"
				c := math.Round(*cost*100) / 100
				costVal = &c
			} else {
				if geofence != nil && strings.EqualFold(strings.TrimSpace(*geofence), "home") {
					costState = "solar"
					zero := 0.0
					costVal = &zero
				} else {
					costState = "free"
					zero := 0.0
					costVal = &zero
				}
			}
		} else {
			costState = "unknown"
		}

		out = append(out, Activity{
			ID: fmt.Sprintf("c%d", id), Kind: "charge", Category: category,
			Title: title,
			Sub:   fmtChargeSub(socStart, socEnd, durMin),
			Right: fmtEnergy(kwh),
			Date:  start, Pt: []float64{lng, lat},
			DurMin: durMin, SocStart: socStart, SocEnd: socEnd,
			KWh: math.Round(kwh*10) / 10, PeakKw: peakKw,
			Cost: costVal, CostState: costState, OutsideTemp: outsideTemp,
		})
	}
	return out, rows.Err()
}

// classifyCharge follows the spec: DC fast charging is a supercharger stop;
// AC inside a named geofence is home; other AC is destination charging.
func classifyCharge(fast bool, geofence, addrName, city *string) (category, title string) {
	deref := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	g, a, c := deref(geofence), deref(addrName), deref(city)
	switch {
	case fast:
		title = a
		if title == "" {
			title = "Supercharger"
		}
		if c != "" && !strings.Contains(title, c) {
			title += " " + c
		}
		return "supercharger", title
	case g != "":
		title = g
		if c != "" && !strings.Contains(g, c) {
			title += " — " + c
		}
		if strings.EqualFold(strings.TrimSpace(g), "home") {
			return "home", title
		}
		return "destination", title
	default:
		title = a
		if title == "" {
			title = c
		}
		if title == "" {
			title = "Unknown"
		}
		return "destination", title + " (destination)"
	}
}

// Featured preselection is a demo-mode concept; real data has none.
func (d *DB) Featured() []string { return nil }

// ---- detail -------------------------------------------------------------------

func (d *DB) Detail(ctx context.Context, id string) (*Detail, error) {
	kind, num, ok := parseActivityID(id)
	if !ok {
		return nil, nil
	}
	all := Range{From: time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC), To: time.Now().Add(24 * time.Hour), AllTime: true}
	if kind == 'd' {
		acts, _, err := d.driveFeed(ctx, all, 1, all.To, &num)
		if err != nil || len(acts) == 0 {
			return nil, err
		}
		det := &Detail{Activity: acts[0]}
		det.Series, err = d.driveSeries(ctx, num)
		return det, err
	}
	acts, err := d.chargeFeed(ctx, all, 1, all.To, &num)
	if err != nil || len(acts) == 0 {
		return nil, err
	}
	det := &Detail{Activity: acts[0]}
	if err := d.chargeCurve(ctx, num, det); err != nil {
		return nil, err
	}
	return det, nil
}

// driveSeries samples speed and battery level over the drive, thinned in SQL
// to ~48 points for the panel chart.
func (d *DB) driveSeries(ctx context.Context, driveID int) ([]SeriesPoint, error) {
	const q = `
SELECT date, COALESCE(speed,0)::float8, COALESCE(battery_level,0)::float8
FROM (
  SELECT p.date, p.speed, p.battery_level,
         row_number() OVER (ORDER BY p.date) AS rn,
         count(*)     OVER () AS n
  FROM positions p
  WHERE p.drive_id = $1
) s
WHERE (rn - 1) % GREATEST(1, n / 48) = 0 OR rn = n
ORDER BY date`
	rows, err := d.pool.Query(ctx, q, driveID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SeriesPoint
	for rows.Next() {
		var p SeriesPoint
		if err := rows.Scan(&p.T, &p.Speed, &p.Soc); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// chargeCurve fills the power-vs-SoC curve (mean power per battery percent)
// and its aggregates, plus the rated-range gain of the session.
func (d *DB) chargeCurve(ctx context.Context, cpID int, det *Detail) error {
	const qCurve = `
SELECT battery_level::float8, avg(charger_power)::float8
FROM charges
WHERE charging_process_id = $1 AND charger_power > 0 AND battery_level IS NOT NULL
GROUP BY battery_level
ORDER BY battery_level`
	rows, err := d.pool.Query(ctx, qCurve, cpID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var p CurvePoint
		if err := rows.Scan(&p.Soc, &p.Kw); err != nil {
			return err
		}
		p.Kw = math.Round(p.Kw*10) / 10
		det.Curve = append(det.Curve, p)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	const qAgg = `
SELECT COALESCE(max(ch.charger_power),0)::float8,
       COALESCE(avg(ch.charger_power),0)::float8,
       COALESCE(min(ch.charger_power),0)::float8,
       (SELECT GREATEST(0, COALESCE(cp.end_rated_range_km - cp.start_rated_range_km,
                                    cp.end_ideal_range_km - cp.start_ideal_range_km, 0))::float8
          FROM charging_processes cp WHERE cp.id = $1),
       (SELECT cp.charge_energy_used::float8 FROM charging_processes cp WHERE cp.id = $1),
       (SELECT cp.charge_energy_added::float8 FROM charging_processes cp WHERE cp.id = $1),
       COALESCE(max(ch.charger_voltage), 0)::int,
       COALESCE(max(ch.charger_actual_current), 0)::int,
       COALESCE(max(ch.charger_phases), 0)::int,
       COALESCE(bool_or(ch.fast_charger_present), false),
       COALESCE(max(NULLIF(NULLIF(ch.fast_charger_brand, '<invalid>'), '')), ''),
       COALESCE(max(NULLIF(NULLIF(ch.fast_charger_type, '<invalid>'), '')), ''),
       COALESCE(bool_or(ch.battery_heater), false)
FROM charges ch
WHERE ch.charging_process_id = $1 AND ch.charger_power > 0`
	var peak, avg, min, rangeAdded float64
	var energyUsed, energyAdded *float64
	var volt, curr, phases int
	var fast, heater bool
	var brand, ctype string
	if err := d.pool.QueryRow(ctx, qAgg, cpID).Scan(&peak, &avg, &min, &rangeAdded, &energyUsed, &energyAdded, &volt, &curr, &phases, &fast, &brand, &ctype, &heater); err != nil {
		return err
	}
	det.PeakKw = peak
	det.AvgKw = math.Round(avg)
	det.MinKw = min
	det.RangeAddedKm = math.Round(rangeAdded)
	det.FastCharger = fast
	det.ChargerBrand = brand
	det.ChargerType = ctype
	det.BatteryHeater = heater
	if !fast {
		if volt > 0 {
			v := volt
			det.ChargerVoltage = &v
		}
		if curr > 0 {
			c := curr
			det.ChargerCurrent = &c
		}
		if phases > 0 {
			p := phases
			det.ChargerPhases = &p
		}
	}
	if energyUsed != nil && *energyUsed > 0 {
		eu := math.Round(*energyUsed*10) / 10
		det.EnergyUsed = &eu
		if energyAdded != nil && *energyAdded > 0 {
			eff := math.Round((*energyAdded / *energyUsed)*1000) / 10
			det.ChargerEff = &eff
		}
	}
	if det.Cost != nil {
		var denom float64
		if energyUsed != nil && *energyUsed > 0 {
			denom = *energyUsed
		} else if energyAdded != nil && *energyAdded > 0 {
			denom = *energyAdded
		}
		if denom > 0 {
			rate := math.Round((*det.Cost/denom)*1000) / 1000
			det.RatePerKwh = &rate
		}
	}
	return nil
}

// traces returns the simplified [lng,lat,speed] polyline per drive. Positions
// are pre-thinned in SQL (TeslaMate logs about one row per second, so long
// drives run to tens of thousands of rows) and then Douglas-Peucker keeps the
// shape under maxTracePoints.
func (d *DB) traces(ctx context.Context, driveIDs []int) (map[int][][]float64, error) {
	const q = `
SELECT drive_id, longitude, latitude, speed
FROM (
  SELECT p.drive_id, p.longitude::float8 AS longitude, p.latitude::float8 AS latitude,
         COALESCE(p.speed,0)::float8 AS speed,
         row_number() OVER (PARTITION BY p.drive_id ORDER BY p.date) AS rn,
         count(*)     OVER (PARTITION BY p.drive_id) AS n
  FROM positions p
  WHERE p.drive_id = ANY($1)
    AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
) s
WHERE (rn - 1) % GREATEST(1, n / 300) = 0 OR rn = n
ORDER BY drive_id, rn`
	rows, err := d.pool.Query(ctx, q, driveIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	raw := map[int][][]float64{}
	for rows.Next() {
		var id int
		var lng, lat, speed float64
		if err := rows.Scan(&id, &lng, &lat, &speed); err != nil {
			return nil, err
		}
		raw[id] = append(raw[id], []float64{lng, lat, speed})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make(map[int][][]float64, len(raw))
	for id, pts := range raw {
		out[id] = simplify(pts, maxTracePoints)
	}
	return out, nil
}

func (d *DB) Standby(ctx context.Context, r Range) (StandbyDrain, error) {
	from, to := r.From, r.To
	if r.AllTime {
		first, err := d.firstActivityDate(ctx, r.CarID)
		if err == nil && !first.IsZero() {
			from = first
		}
	}

	const q = `
WITH merge AS (
 SELECT 
    c.start_date AS start_date,
    c.end_date AS end_date,
    c.start_rated_range_km AS start_rated_range_km,
    c.end_rated_range_km AS end_rated_range_km,
    start_battery_level,
    end_battery_level,
    p.odometer AS start_km,
    p.odometer AS end_km,
    c.geofence_id AS geofence_id
 FROM charging_processes c
 JOIN positions p ON c.position_id = p.id
 WHERE ($3::int IS NULL OR c.car_id = $3)
 UNION ALL
 SELECT 
    d.start_date AS start_date,
    d.end_date AS end_date,
    d.start_rated_range_km AS start_rated_range_km,
    d.end_rated_range_km AS end_rated_range_km,
    start_position.battery_level AS start_battery_level,
    end_position.battery_level AS end_battery_level,
    d.start_km AS start_km,
    d.end_km AS end_km,
    d.end_geofence_id AS geofence_id
 FROM drives d
 JOIN positions start_position ON d.start_position_id = start_position.id
 JOIN positions end_position ON d.end_position_id = end_position.id
 WHERE ($3::int IS NULL OR d.car_id = $3)
),
v AS (
 SELECT
    lag(t.end_date) OVER w AS start_date,
    t.start_date AS end_date,
    lag(t.end_rated_range_km) OVER w AS start_range,
    t.start_rated_range_km AS end_range,
    lag(t.end_km) OVER w AS start_km,
    t.start_km AS end_km,
    EXTRACT(EPOCH FROM (t.start_date - lag(t.end_date) OVER w)) AS duration,
    lag(t.end_battery_level) OVER w AS start_battery_level,
    t.start_battery_level AS end_battery_level,
    lag(t.geofence_id) OVER w AS geofence_id
  FROM merge t
  WINDOW w AS (ORDER BY t.start_date ASC)
)
SELECT
  COUNT(*) as sessions_count,
  COALESCE(SUM(v.duration)/3600.0, 0)::float8 as total_parked_hours,
  COALESCE(SUM(GREATEST(0, (v.start_range - v.end_range) * c.efficiency)), 0)::float8 as total_kwh,
  COALESCE(SUM(CASE WHEN gf.name = 'Home' THEN v.duration/3600.0 ELSE 0 END), 0)::float8 as home_hours,
  COALESCE(SUM(CASE WHEN gf.name = 'Home' THEN GREATEST(0, (v.start_range - v.end_range) * c.efficiency) ELSE 0 END), 0)::float8 as home_kwh,
  COALESCE(SUM(CASE WHEN gf.name != 'Home' OR gf.name IS NULL THEN v.duration/3600.0 ELSE 0 END), 0)::float8 as away_hours,
  COALESCE(SUM(CASE WHEN gf.name != 'Home' OR gf.name IS NULL THEN GREATEST(0, (v.start_range - v.end_range) * c.efficiency) ELSE 0 END), 0)::float8 as away_kwh
FROM v
JOIN cars c ON ($3::int IS NULL OR c.id = $3)
LEFT JOIN geofences gf ON v.geofence_id = gf.id
WHERE v.duration >= 3600
  AND v.end_km - v.start_km < 1
  AND v.start_date >= $1 AND v.start_date < $2;`

	var out StandbyDrain
	row := d.pool.QueryRow(ctx, q, from, to, r.CarID)
	if err := row.Scan(
		&out.SessionsCount,
		&out.ParkedHours,
		&out.TotalKWh,
		&out.HomeSleepHours,
		&out.HomeSleepKWh,
		&out.AwaySentryHours,
		&out.AwaySentryKWh,
	); err != nil {
		return out, err
	}

	// Query dynamic weighted average charging rates from actual charging sessions
	const qRates = `
SELECT 
    COALESCE(SUM(CASE WHEN gf.name = 'Home' THEN c.cost ELSE 0 END), 0)::float8,
    COALESCE(SUM(CASE WHEN gf.name = 'Home' THEN c.charge_energy_added ELSE 0 END), 0)::float8,
    COALESCE(SUM(CASE WHEN gf.name != 'Home' OR gf.name IS NULL THEN c.cost ELSE 0 END), 0)::float8,
    COALESCE(SUM(CASE WHEN gf.name != 'Home' OR gf.name IS NULL THEN c.charge_energy_added ELSE 0 END), 0)::float8
FROM charging_processes c
LEFT JOIN geofences gf ON c.geofence_id = gf.id
WHERE ($3::int IS NULL OR c.car_id = $3)
  AND c.start_date >= $1 AND c.start_date < $2;`

	var homeCost, homeKwh, awayCost, awayKwh float64
	_ = d.pool.QueryRow(ctx, qRates, from, to, r.CarID).Scan(&homeCost, &homeKwh, &awayCost, &awayKwh)

	homeRate := 0.0217 // all-time empirical baseline fallback
	if homeKwh > 0 && homeCost >= 0 {
		homeRate = homeCost / homeKwh
	}

	awayRate := 0.1766 // all-time empirical baseline fallback
	if awayKwh > 0 && awayCost > 0 {
		awayRate = awayCost / awayKwh
	}

	out.HomeRateEur = math.Round(homeRate*1000) / 1000
	out.AwayRateEur = math.Round(awayRate*1000) / 1000
	out.HomeSleepCost = math.Round(out.HomeSleepKWh*homeRate*100) / 100
	out.AwaySentryCost = math.Round(out.AwaySentryKWh*awayRate*100) / 100
	out.TotalCostEur = math.Round((out.HomeSleepCost+out.AwaySentryCost)*100) / 100

	if out.ParkedHours > 0 {
		out.AvgWatts = math.Round((out.TotalKWh/out.ParkedHours)*10000) / 10
	}
	out.TotalKWh = math.Round(out.TotalKWh*10) / 10
	out.HomeSleepKWh = math.Round(out.HomeSleepKWh*10) / 10
	out.AwaySentryKWh = math.Round(out.AwaySentryKWh*10) / 10
	out.ParkedHours = math.Round(out.ParkedHours*10) / 10
	out.HomeSleepHours = math.Round(out.HomeSleepHours*10) / 10
	out.AwaySentryHours = math.Round(out.AwaySentryHours*10) / 10

	return out, nil
}

func (db *DB) BmsFacts(ctx context.Context, carID int, deepTarget int) (BmsDbFacts, error) {
	if carID <= 0 {
		carID = 1
	}
	if deepTarget <= 0 {
		deepTarget = 20
	}
	out := BmsDbFacts{
		CurrentSoC:      50,
		PackCapacityKwh: 60.0,
		AvgWhPerKm:      172.0,
		AvgAcEffPct:     88.0,
	}

	var last100, lastDeep *time.Time
	_ = db.pool.QueryRow(ctx, `
		SELECT MAX(end_date)
		FROM charging_processes
		WHERE car_id = $1 AND end_battery_level >= 99
	`, carID).Scan(&last100)
	out.Last100At = last100

	_ = db.pool.QueryRow(ctx, `
		SELECT MAX(end_date)
		FROM charging_processes
		WHERE car_id = $1 AND start_battery_level <= $2 AND end_battery_level >= 99
	`, carID, deepTarget).Scan(&lastDeep)
	out.LastDeepAt = lastDeep

	var acEff float64
	if err := db.pool.QueryRow(ctx, `
		SELECT COALESCE(AVG(charge_energy_added / NULLIF(charge_energy_used, 0) * 100), 88.0)::float8
		FROM charging_processes
		WHERE car_id = $1 AND charge_energy_used > 2 AND charge_energy_added > 1
	`, carID).Scan(&acEff); err == nil && acEff >= 75 && acEff <= 98 {
		out.AvgAcEffPct = acEff
	}

	var soc int
	var idealKm, carEff float64
	var socAt time.Time
	_ = db.pool.QueryRow(ctx, `SELECT COALESCE(efficiency, 0.13452)::float8 FROM cars WHERE id = $1`, carID).Scan(&carEff)
	if carEff <= 0 {
		carEff = 0.13452
	}
	if err := db.pool.QueryRow(ctx, `
		SELECT COALESCE(usable_battery_level, battery_level)::int,
		       COALESCE(ideal_battery_range_km, 0)::float8,
		       date
		FROM positions
		WHERE car_id = $1 AND battery_level IS NOT NULL
		ORDER BY date DESC LIMIT 1
	`, carID).Scan(&soc, &idealKm, &socAt); err == nil {
		out.CurrentSoC = soc
		out.CurrentSoCAt = socAt
		if soc > 5 && idealKm > 20 {
			pack := (idealKm / (float64(soc) / 100.0)) * carEff
			if pack >= 45 && pack <= 110 {
				out.PackCapacityKwh = pack
			}
		}
	}

	var totalKm90, totalRangeDeltaKm float64
	_ = db.pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(distance), 0)::float8,
		       COALESCE(SUM(GREATEST(0, start_ideal_range_km - end_ideal_range_km)), 0)::float8
		FROM drives
		WHERE car_id = $1 AND start_date >= NOW() - INTERVAL '90 days' AND distance > 0.2
	`, carID).Scan(&totalKm90, &totalRangeDeltaKm)
	if totalKm90 > 50 && totalRangeDeltaKm > 10 {
		whKm := (totalRangeDeltaKm * carEff * 1000.0) / totalKm90
		if whKm >= 100 && whKm <= 300 {
			out.AvgWhPerKm = whKm
		}
	}

	rows, err := db.pool.Query(ctx, `
		SELECT EXTRACT(DOW FROM start_date AT TIME ZONE 'Europe/Madrid')::int AS dow,
		       COALESCE(SUM(distance), 0)::float8
		FROM drives
		WHERE car_id = $1 AND start_date >= NOW() - INTERVAL '90 days' AND distance > 0.2
		GROUP BY dow
	`, carID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var dow int
			var sumKm float64
			if rows.Scan(&dow, &sumKm) == nil && dow >= 0 && dow < 7 {
				out.WeekdayAvgKm[dow] = sumKm / 12.85
			}
		}
	}

	var carState string
	if err := db.pool.QueryRow(ctx, `
		SELECT COALESCE(state, 'online')
		FROM states
		WHERE car_id = $1
		ORDER BY start_date DESC LIMIT 1
	`, carID).Scan(&carState); err == nil && carState != "" {
		out.CarState = carState
	} else {
		out.CarState = "online"
	}

	var openDrive int
	if err := db.pool.QueryRow(ctx, `
		SELECT COUNT(*)::int FROM drives WHERE car_id = $1 AND end_date IS NULL
	`, carID).Scan(&openDrive); err == nil && openDrive > 0 {
		out.CarState = "driving"
	}

	_ = db.pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(distance), 0)::float8
		FROM drives
		WHERE car_id = $1
		  AND start_date >= date_trunc('day', NOW() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid'
		  AND distance > 0.1
	`, carID).Scan(&out.TodayDrivenKm)

	return out, nil
}
