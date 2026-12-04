package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type BmsDbFacts struct {
	CurrentSoC      int
	CurrentSoCAt    time.Time
	PackCapacityKwh float64
	Last100At       *time.Time
	LastDeepAt      *time.Time
	AvgWhPerKm      float64
	AvgAcEffPct     float64
	WeekdayAvgKm    [7]float64 // 0=Sun .. 6=Sat
	CarState        string
	TodayDrivenKm   float64
}

type BmsConfig struct {
	IcpLimitKw        float64 `json:"icp_limit_kw"`
	HouseBaseWatts    float64 `json:"house_base_watts"`
	FvMinBaseWatts    float64 `json:"fv_min_base_watts"`
	CadenceDays       int     `json:"cadence_days"`
	DeepSocTarget     int     `json:"deep_soc_target"`
	MaxIdleHoursAt100 float64 `json:"max_idle_hours_at_100"`
	AcEfficiencyPct   float64 `json:"ac_efficiency_pct"`
	UseCustomPrices   bool    `json:"use_custom_prices"`
	PriceP1           float64 `json:"price_p1"`
	PriceP2           float64 `json:"price_p2"`
	PriceP3           float64 `json:"price_p3"`
	TripTargetISO     string  `json:"trip_target_iso"`
}

type SolarDayForecast struct {
	Date         string  `json:"date"`
	DayName      string  `json:"day_name"`
	Kwh          float64 `json:"kwh"`
	KwhP10       float64 `json:"kwh_p10"`
	KwhP90       float64 `json:"kwh_p90"`
	PeakHoursKwh float64 `json:"peak_hours_kwh"`
	Condition    string  `json:"condition"`
	ActualKwh    float64 `json:"actual_kwh"`
}

type SolarTariff struct {
	CurrentPrice  float64   `json:"current_price"`
	CurrentPeriod string    `json:"current_period"`
	P1Peak        float64   `json:"p1_peak"`
	P2Flat        float64   `json:"p2_flat"`
	P3Valley      float64   `json:"p3_valley"`
	HourlyPrices  []float64 `json:"hourly_prices"`
}

type SolarV2C struct {
	Profile        string `json:"profile"`
	Paused         bool   `json:"paused"`
	Connected      bool   `json:"connected"`
	Charging       bool   `json:"charging"`
	MaxIntensityA  int    `json:"max_intensity_a"`
	CarChargeLimit int    `json:"car_charge_limit"`
	SentryMode     bool   `json:"sentry_mode"`
}

type SolarData struct {
	UpdatedAt string             `json:"updated_at"`
	Source    string             `json:"source"`
	Forecasts []SolarDayForecast `json:"forecasts"`
	Tariff    SolarTariff        `json:"tariff"`
	V2C       SolarV2C           `json:"v2c"`
}

type BmsDayProjection struct {
	Date             string  `json:"date"`
	DayName          string  `json:"day_name"`
	ProjectedDriveKm float64 `json:"projected_drive_km"`
	ProjectedEndSoC  float64 `json:"projected_end_soc"`
	PlannedEndSoC    float64 `json:"planned_end_soc"`
	SolcastKwh       float64 `json:"solcast_kwh"`
	Condition        string  `json:"condition"`
	ActualKwh        float64 `json:"actual_kwh"`
	IsWeekend        bool    `json:"is_weekend"`
	Recommended      bool    `json:"recommended"`
}

type BmsProposal struct {
	Title             string   `json:"title"`
	RecommendedDate   string   `json:"recommended_date"`
	SolarStartISO     string   `json:"solar_start_iso"`
	BoostStartISO     string   `json:"boost_start_iso"`
	TargetEndISO      string   `json:"target_end_iso"`
	StartSoCEstimate  float64  `json:"start_soc_estimate"`
	DrainKwhNeeded    float64  `json:"drain_kwh_needed"`
	DrainKmNeeded     float64  `json:"drain_km_needed"`
	DrainClimateHours float64  `json:"drain_climate_hours"`
	WallKwhNeeded     float64  `json:"wall_kwh_needed"`
	EstSolarKwh       float64  `json:"est_solar_kwh"`
	EstGridKwh        float64  `json:"est_grid_kwh"`
	EstCostEur        float64  `json:"est_cost_eur"`
	EstDurationHours  float64  `json:"est_duration_hours"`
	IdleHoursAt100    float64  `json:"idle_hours_at_100"`
	IdleWarning       string   `json:"idle_warning,omitempty"`
	AdviceLines       []string `json:"advice_lines"`
}

type BmsScheduleState struct {
	Status         string `json:"status"` // "idle" | "scheduled" | "paused" | "cancelled"
	Mode           string `json:"mode"`   // "accept" | "manual"
	SolarStartISO  string `json:"solar_start_iso"`
	BoostStartISO  string `json:"boost_start_iso"`
	TargetEndISO   string `json:"target_end_iso"`
	Paused         bool   `json:"paused"`
	UpdatedAt      string `json:"updated_at"`
	LastWebhookOK  bool   `json:"last_webhook_ok"`
	LastWebhookErr string `json:"last_webhook_err,omitempty"`
}

type BmsCalibrationResponse struct {
	Status          string             `json:"status"` // "optimal" | "due_soon" | "due"
	DaysSinceDeep   *int               `json:"days_since_deep"`
	DaysSince100    *int               `json:"days_since_100"`
	CurrentSoC      int                `json:"current_soc"`
	PackCapacityKwh float64            `json:"pack_capacity_kwh"`
	AvgWhPerKm      float64            `json:"avg_wh_per_km"`
	EffectiveGridKw float64            `json:"effective_grid_kw"`
	Config          BmsConfig          `json:"config"`
	SolarUpdatedAt  string             `json:"solar_updated_at"`
	V2C             SolarV2C           `json:"v2c"`
	Tariff          SolarTariff        `json:"tariff"`
	Days            []BmsDayProjection `json:"days"`
	Proposal        BmsProposal        `json:"proposal"`
	CarState        string             `json:"car_state"`
	TodayDrivenKm   float64            `json:"today_driven_km"`
	SentryActive    bool               `json:"sentry_active"`
	DrivingMode     string             `json:"driving_mode"`
	AvgDailyKm      float64            `json:"avg_daily_km"`
	CoastSummary    string             `json:"coast_summary"`
	Schedule        BmsScheduleState   `json:"schedule"`
}

func defaultBmsConfig() BmsConfig {
	return BmsConfig{
		IcpLimitKw:        4.2,
		HouseBaseWatts:    600,
		FvMinBaseWatts:    1250,
		CadenceDays:       30,
		DeepSocTarget:     20,
		MaxIdleHoursAt100: 2.0,
		AcEfficiencyPct:   88.0,
		UseCustomPrices:   false,
		PriceP1:           0.171,
		PriceP2:           0.104,
		PriceP3:           0.080,
		TripTargetISO:     "",
	}
}

func econFilePath(name string) string {
	dirs := []string{"/econ", "./econ", "../econ"}
	for _, d := range dirs {
		if info, err := os.Stat(d); err == nil && info.IsDir() {
			return filepath.Join(d, name)
		}
	}
	return filepath.Join("/econ", name)
}

func loadBmsConfig(facts BmsDbFacts) BmsConfig {
	cfg := defaultBmsConfig()
	if facts.AvgAcEffPct >= 75 && facts.AvgAcEffPct <= 98 {
		cfg.AcEfficiencyPct = math.Round(facts.AvgAcEffPct*10) / 10
	}
	p := econFilePath("bms_config.json")
	if data, err := os.ReadFile(p); err == nil {
		var saved BmsConfig
		if json.Unmarshal(data, &saved) == nil {
			if saved.IcpLimitKw > 1.0 {
				cfg.IcpLimitKw = saved.IcpLimitKw
			}
			if saved.HouseBaseWatts >= 0 {
				cfg.HouseBaseWatts = saved.HouseBaseWatts
			}
			if saved.FvMinBaseWatts >= 0 {
				cfg.FvMinBaseWatts = saved.FvMinBaseWatts
			}
			if saved.CadenceDays >= 7 {
				cfg.CadenceDays = saved.CadenceDays
			}
			if saved.DeepSocTarget >= 5 && saved.DeepSocTarget <= 40 {
				cfg.DeepSocTarget = saved.DeepSocTarget
			}
			if saved.MaxIdleHoursAt100 >= 0.5 && saved.MaxIdleHoursAt100 <= 24 {
				cfg.MaxIdleHoursAt100 = saved.MaxIdleHoursAt100
			}
			if saved.AcEfficiencyPct >= 70 && saved.AcEfficiencyPct <= 99 {
				cfg.AcEfficiencyPct = saved.AcEfficiencyPct
			}
			cfg.UseCustomPrices = saved.UseCustomPrices
			if saved.PriceP1 > 0 {
				cfg.PriceP1 = saved.PriceP1
			}
			if saved.PriceP2 > 0 {
				cfg.PriceP2 = saved.PriceP2
			}
			if saved.PriceP3 > 0 {
				cfg.PriceP3 = saved.PriceP3
			}
			cfg.TripTargetISO = strings.TrimSpace(saved.TripTargetISO)
		}
	}
	return cfg
}

func saveJSONAtomic(path string, v any) error {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func loadSolarData() SolarData {
	out := SolarData{
		Tariff: SolarTariff{
			CurrentPrice:  0.104,
			CurrentPeriod: "P2",
			P1Peak:        0.171,
			P2Flat:        0.104,
			P3Valley:      0.080,
		},
		V2C: SolarV2C{
			Profile:       "FV + Min",
			MaxIntensityA: 29,
		},
	}
	p := econFilePath("solar.json")
	if data, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(data, &out)
	}
	return out
}

func loadBmsSchedule() BmsScheduleState {
	out := BmsScheduleState{Status: "idle"}
	p := econFilePath("bms_schedule.json")
	if data, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(data, &out)
	}
	if (out.Status == "scheduled" || out.Status == "paused") && out.TargetEndISO != "" {
		if tEnd, err := time.Parse(time.RFC3339, out.TargetEndISO); err == nil && time.Now().After(tEnd) {
			out.Status = "idle"
			out.Paused = false
		}
	}
	return out
}

func madridLoc() *time.Location {
	loc, err := time.LoadLocation("Europe/Madrid")
	if err != nil {
		return time.Local
	}
	return loc
}

func parseTripTarget(raw string, loc *time.Location) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339, "2006-01-02T15:04", "2006-01-02 15:04"} {
		if t, err := time.ParseInLocation(layout, raw, loc); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

func buildBmsCalibration(facts BmsDbFacts, cfg BmsConfig, solar SolarData, sched BmsScheduleState, tripOverride string, sentryParam string, drivingParam string) BmsCalibrationResponse {
	loc := madridLoc()
	now := time.Now().In(loc)

	tariff := solar.Tariff
	if cfg.UseCustomPrices || tariff.P3Valley <= 0 {
		tariff.P1Peak = cfg.PriceP1
		tariff.P2Flat = cfg.PriceP2
		tariff.P3Valley = cfg.PriceP3
	}

	var daysSinceDeep *int
	if facts.LastDeepAt != nil {
		d := int(math.Floor(now.Sub(*facts.LastDeepAt).Hours() / 24.0))
		if d < 0 {
			d = 0
		}
		daysSinceDeep = &d
	}
	var daysSince100 *int
	if facts.Last100At != nil {
		d := int(math.Floor(now.Sub(*facts.Last100At).Hours() / 24.0))
		if d < 0 {
			d = 0
		}
		daysSince100 = &d
	}

	status := "optimal"
	if daysSinceDeep == nil || *daysSinceDeep >= cfg.CadenceDays {
		status = "due"
	} else if *daysSinceDeep >= cfg.CadenceDays-5 {
		status = "due_soon"
	}

	effectiveGridKw := math.Max(1.4, cfg.IcpLimitKw-(cfg.HouseBaseWatts/1000.0))
	acEff := math.Max(0.75, math.Min(0.98, cfg.AcEfficiencyPct/100.0))
	packKwh := facts.PackCapacityKwh
	if packKwh <= 0 {
		packKwh = 60.0
	}
	whPerKm := facts.AvgWhPerKm
	if whPerKm <= 0 {
		whPerKm = 172.0
	}

	// Build 7-day SoC projection
	solarByDate := map[string]SolarDayForecast{}
	for _, f := range solar.Forecasts {
		solarByDate[f.Date] = f
	}

	sentryActive := solar.V2C.SentryMode
	if sentryParam == "on" {
		sentryActive = true
	} else if sentryParam == "off" {
		sentryActive = false
	}
	drivingMode := "usual"
	if drivingParam == "parked" {
		drivingMode = "parked"
	}

	sumKm := 0.0
	for _, wkm := range facts.WeekdayAvgKm {
		sumKm += wkm
	}
	avgDailyKm := sumKm / 7.0
	// Sentry uses ~275W (~6.6 kWh/day) and Tesla disables it at 20% SoC; sleep uses ~17W (~0.4 kWh/day)
	sentryKwhPerDay := 0.4
	if sentryActive {
		sentryKwhPerDay = 6.6
	}

	days := make([]BmsDayProjection, 0, 7)
	simSoC := float64(facts.CurrentSoC)
	for i := 0; i < 7; i++ {
		d := now.AddDate(0, 0, i)
		dateStr := d.Format("2006-01-02")
		dow := int(d.Weekday())
		km := facts.WeekdayAvgKm[dow]
		if drivingMode == "parked" {
			km = 0
		} else if i == 0 {
			// Subtract km already driven today
			km = math.Max(0, km-facts.TodayDrivenKm)
		}
		driveKwh := (km * whPerKm) / 1000.0
		simSoC = math.Max(5.0, simSoC-(driveKwh/packKwh)*100.0)
		if sentryActive && simSoC > 20.0 {
			sentryFrac := 1.0
			if i == 0 {
				sentryFrac = math.Max(0.1, float64(24-now.Hour())/24.0)
			}
			sentryPct := (sentryKwhPerDay * sentryFrac / packKwh) * 100.0
			simSoC = math.Max(20.0, simSoC-sentryPct)
		} else if !sentryActive {
			sleepPct := (0.4 / packKwh) * 100.0
			simSoC = math.Max(5.0, simSoC-sleepPct)
		}
		fc := solarByDate[dateStr]
		sol := fc.Kwh
		isWknd := dow == 0 || dow == 6
		days = append(days, BmsDayProjection{
			Date:             dateStr,
			DayName:          d.Format("Mon"),
			ProjectedDriveKm: math.Round(km*10) / 10,
			ProjectedEndSoC:  math.Round(simSoC*10) / 10,
			SolcastKwh:       math.Round(sol*10) / 10,
			Condition:        fc.Condition,
			ActualKwh:        math.Round(fc.ActualKwh*10) / 10,
			IsWeekend:        isWknd,
		})
	}

	// Determine target departure time (either explicit trip override or best window in 7 days)
	tripRaw := strings.TrimSpace(tripOverride)
	if tripRaw == "" {
		tripRaw = cfg.TripTargetISO
	}
	targetTime, hasTrip := parseTripTarget(tripRaw, loc)
	bestIdx := 4 // fallback
	if !hasTrip {
		bestScore := -1e9
		for i := 1; i < len(days); i++ {
			d := days[i]
			// Next day or same-day drive usability (so battery doesn't sit at 100%)
			driveKm := d.ProjectedDriveKm
			if i+1 < len(days) && days[i+1].ProjectedDriveKm > driveKm {
				driveKm = days[i+1].ProjectedDriveKm
			}
			// Prefer days after SoC naturally approaches DeepSocTarget, with weekend P3 valley + good Solcast
			prevSoC := days[i-1].ProjectedEndSoC
			socPenalty := math.Abs(prevSoC - float64(cfg.DeepSocTarget))
			score := 0.0
			if d.IsWeekend {
				score += 35.0
			}
			score += d.SolcastKwh * 1.4
			if i > 0 {
				score += days[i-1].SolcastKwh * 1.1
			}
			score += math.Min(30.0, driveKm*0.6)
			score -= socPenalty * 0.9
			if score > bestScore {
				bestScore = score
				bestIdx = i
			}
		}
		days[bestIdx].Recommended = true
		dDate, _ := time.ParseInLocation("2006-01-02", days[bestIdx].Date, loc)
		targetTime = time.Date(dDate.Year(), dDate.Month(), dDate.Day(), 11, 30, 0, 0, loc)
	} else {
		tDate := targetTime.Format("2006-01-02")
		for i := range days {
			if days[i].Date == tDate {
				days[i].Recommended = true
			}
		}
	}

	// Compute drain needed from current SoC down to DeepSocTarget
	startSoC := float64(cfg.DeepSocTarget)
	if float64(facts.CurrentSoC) < startSoC {
		startSoC = float64(facts.CurrentSoC)
	}
	drainKwh := math.Max(0, (float64(facts.CurrentSoC)-startSoC)/100.0*packKwh)
	drainKm := (drainKwh * 1000.0) / whPerKm
	drainClimateH := drainKwh / 2.8 // ~2.8 kW parked climate/camp mode

	// Compute energy required for startSoC -> 100%
	battKwhNeeded := ((100.0 - startSoC) / 100.0) * packKwh
	wallKwhNeeded := battKwhNeeded / acEff

	// Finish 30m before targetTime so BMS balances & car doesn't sit idle at 100%
	chargeEnd := targetTime.Add(-30 * time.Minute)
	if chargeEnd.Before(now.Add(1 * time.Hour)) {
		chargeEnd = now.Add(time.Duration(math.Ceil(wallKwhNeeded/effectiveGridKw)) * time.Hour)
	}

	// Check solar window the day before chargeEnd (or same day if chargeEnd >= 15:00)
	solarDay := chargeEnd.AddDate(0, 0, -1)
	if chargeEnd.Hour() >= 15 {
		solarDay = chargeEnd
	}
	solarDayStr := solarDay.Format("2006-01-02")
	solarForecast := solarByDate[solarDayStr]
	solarStart := time.Date(solarDay.Year(), solarDay.Month(), solarDay.Day(), 10, 30, 0, 0, loc)
	sunset := time.Date(solarDay.Year(), solarDay.Month(), solarDay.Day(), 17, 30, 0, 0, loc)

	estSolarKwh := 0.0
	if solarForecast.PeakHoursKwh > 2.0 && solarStart.Before(chargeEnd) && sunset.After(now) {
		// Assume ~65% of Solcast PV + FV+Min 1.25kW base over solar window (up to 7h)
		availPv := solarForecast.PeakHoursKwh * 0.65
		estSolarKwh = math.Min(wallKwhNeeded*0.45, availPv)
	}
	gridBaseSolarKwh := 0.0
	if estSolarKwh > 0 {
		solarWinH := sunset.Sub(solarStart).Hours()
		if solarWinH > 0 {
			gridBaseSolarKwh = math.Min(wallKwhNeeded-estSolarKwh, solarWinH*(cfg.FvMinBaseWatts/1000.0))
		}
	}

	remainingGridKwh := math.Max(0, wallKwhNeeded-estSolarKwh-gridBaseSolarKwh)
	boostHours := remainingGridKwh / effectiveGridKw
	boostStart := chargeEnd.Add(-time.Duration(boostHours * float64(time.Hour)))
	if estSolarKwh > 0 && boostStart.Before(sunset) && sunset.Before(chargeEnd) {
		boostStart = sunset
	}
	if boostStart.Before(now) {
		boostStart = now
	}
	if solarStart.Before(now) {
		solarStart = now
	}
	if estSolarKwh <= 0 {
		solarStart = boostStart
	}

	totalGridKwh := gridBaseSolarKwh + remainingGridKwh
	// Weekend P3 vs weekday P3/P2 blend
	gridRate := tariff.P3Valley
	if chargeEnd.Weekday() != time.Saturday && chargeEnd.Weekday() != time.Sunday {
		gridRate = (tariff.P3Valley*0.75 + tariff.P2Flat*0.25)
	}
	estCost := totalGridKwh * gridRate
	totalHours := chargeEnd.Sub(solarStart).Hours()
	if totalHours < 0 {
		totalHours = wallKwhNeeded / effectiveGridKw
	}
	idleH := targetTime.Sub(chargeEnd).Hours()
	if idleH < 0 {
		idleH = 0
	}

	idleWarn := ""
	if idleH > cfg.MaxIdleHoursAt100 {
		idleWarn = fmt.Sprintf("Finishes %.1fh before departure (target <= %.1fh to avoid sitting at 100%%).", idleH, cfg.MaxIdleHoursAt100)
	}

	title := "Monthly BMS Calibration Window"
	if hasTrip {
		title = fmt.Sprintf("Trip Plan: 100%% by %s", targetTime.Format("Mon 15:04"))
	}

	advice := []string{
		fmt.Sprintf("1. Drop from %d%% to %d%%: drive ~%.0f km, or run Climate/Sentry for ~%.1fh while parked.", facts.CurrentSoC, int(startSoC), drainKm, drainClimateH),
		fmt.Sprintf("2. Let the car sleep 1 to 3 hours at %d%% or lower so the battery calibrates.", int(startSoC)),
	}
	stepNum := 3
	if estSolarKwh > 1.0 {
		advice = append(advice, fmt.Sprintf("%d. Start FV + Min on %s to use ~%.1f kWh of solar (%.1f kWh forecast).", stepNum, solarStart.Format("Mon 15:04"), estSolarKwh, solarForecast.Kwh))
		stepNum++
	}
	advice = append(advice, fmt.Sprintf("%d. Switch to Boost at %s (%.1f kW max) to reach 100%% by %s.", stepNum, boostStart.Format("Mon 15:04"), effectiveGridKw, chargeEnd.Format("Mon 15:04")))

	// Compute planned SoC trajectory (drain to DeepSocTarget -> charge to 100% -> post-trip use)
	planSoC := float64(facts.CurrentSoC)
	targetDateStr := targetTime.Format("2006-01-02")
	solarDateStr := solarStart.Format("2006-01-02")
	for i := range days {
		d := &days[i]
		drivePct := (d.ProjectedDriveKm * whPerKm / 1000.0) / packKwh * 100.0
		if d.Date < solarDateStr {
			planSoC = math.Max(startSoC, planSoC-drivePct)
			if i+1 < len(days) && days[i+1].Date == solarDateStr {
				planSoC = startSoC
			}
		} else if d.Date == solarDateStr && d.Date != targetDateStr {
			addedPct := ((estSolarKwh + gridBaseSolarKwh) * acEff / packKwh) * 100.0
			planSoC = math.Min(95.0, startSoC+addedPct)
		} else if d.Date == targetDateStr {
			planSoC = 100.0
		} else {
			planSoC = math.Max(10.0, planSoC-drivePct)
		}
		d.PlannedEndSoC = math.Round(planSoC*10) / 10
	}

	driveDesc := fmt.Sprintf("Usual driving (~%.0f km/d)", avgDailyKm)
	if drivingMode == "parked" {
		driveDesc = "Parked (0 km/d)"
	}
	sentryDesc := "Sentry OFF (~0.7%/d sleep)"
	if sentryActive {
		sentryDesc = "Sentry ON (~11%/d, stops at 20%)"
	}
	coastSummary := fmt.Sprintf("Coast assumes: %s + %s", driveDesc, sentryDesc)
	if facts.CarState == "driving" {
		coastSummary += " · Car is driving now"
	}

	return BmsCalibrationResponse{
		Status:          status,
		DaysSinceDeep:   daysSinceDeep,
		DaysSince100:    daysSince100,
		CurrentSoC:      facts.CurrentSoC,
		PackCapacityKwh: math.Round(packKwh*10) / 10,
		AvgWhPerKm:      math.Round(whPerKm),
		EffectiveGridKw: math.Round(effectiveGridKw*100) / 100,
		Config:          cfg,
		SolarUpdatedAt:  solar.UpdatedAt,
		V2C:             solar.V2C,
		Tariff:          tariff,
		Days:            days,
		Proposal: BmsProposal{
			Title:             title,
			RecommendedDate:   targetTime.Format("2006-01-02"),
			SolarStartISO:     solarStart.Format(time.RFC3339),
			BoostStartISO:     boostStart.Format(time.RFC3339),
			TargetEndISO:      chargeEnd.Format(time.RFC3339),
			StartSoCEstimate:  startSoC,
			DrainKwhNeeded:    math.Round(drainKwh*10) / 10,
			DrainKmNeeded:     math.Round(drainKm),
			DrainClimateHours: math.Round(drainClimateH*10) / 10,
			WallKwhNeeded:     math.Round(wallKwhNeeded*10) / 10,
			EstSolarKwh:       math.Round(estSolarKwh*10) / 10,
			EstGridKwh:        math.Round(totalGridKwh*10) / 10,
			EstCostEur:        math.Round(estCost*100) / 100,
			EstDurationHours:  math.Round(totalHours*10) / 10,
			IdleHoursAt100:    math.Round(idleH*10) / 10,
			IdleWarning:       idleWarn,
			AdviceLines:       advice,
		},
		CarState:      facts.CarState,
		TodayDrivenKm: math.Round(facts.TodayDrivenKm*10) / 10,
		SentryActive:  sentryActive,
		DrivingMode:   drivingMode,
		AvgDailyKm:    math.Round(avgDailyKm*10) / 10,
		CoastSummary:  coastSummary,
		Schedule:      sched,
	}
}

func sendHAWebhook(webhookURL string, payload any) (bool, string) {
	if strings.TrimSpace(webhookURL) == "" {
		return false, "HA_WEBHOOK_URL not configured"
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return false, err.Error()
	}
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Post(webhookURL, "application/json", bytes.NewReader(b))
	if err != nil {
		return false, err.Error()
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return false, fmt.Sprintf("HA webhook HTTP %d", resp.StatusCode)
	}
	return true, ""
}
