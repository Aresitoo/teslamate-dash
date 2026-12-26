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
	OutsideTempC    *float64
}

type BmsConfig struct {
	IcpLimitKw          float64 `json:"icp_limit_kw"`
	HouseBaseWatts      float64 `json:"house_base_watts"`
	FvMinBaseWatts      float64 `json:"fv_min_base_watts"`
	CadenceDays         int     `json:"cadence_days"`
	RoutineIntervalDays int     `json:"routine_interval_days"`
	DeepIntervalDays    int     `json:"deep_interval_days"`
	DeepSocTarget       int     `json:"deep_soc_target"`
	MaxIdleHoursAt100   float64 `json:"max_idle_hours_at_100"`
	AcEfficiencyPct     float64 `json:"ac_efficiency_pct"`
	UseLearnedProfile   bool    `json:"use_learned_profile"`
	UseCustomPrices     bool    `json:"use_custom_prices"`
	PriceP1             float64 `json:"price_p1"`
	PriceP2             float64 `json:"price_p2"`
	PriceP3             float64 `json:"price_p3"`
	TripTargetISO       string  `json:"trip_target_iso"`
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

type SolarLive struct {
	GridW     float64 `json:"grid_w"`
	PvW       float64 `json:"pv_w"`
	HomeBaseW float64 `json:"home_base_w"`
}

type SolarData struct {
	UpdatedAt string             `json:"updated_at"`
	Source    string             `json:"source"`
	Forecasts []SolarDayForecast `json:"forecasts"`
	Tariff    SolarTariff        `json:"tariff"`
	V2C       SolarV2C           `json:"v2c"`
	Live      SolarLive          `json:"live"`
}

type BmsLearnerFile struct {
	UpdatedAt    string    `json:"updated_at"`
	SampleHours  int       `json:"sample_hours"`
	HourlyBaseKw []float64 `json:"hourly_base_kw"`
	QuietAvgKw   float64   `json:"quiet_avg_kw"`
	MorningAvgKw float64   `json:"morning_avg_kw"`
}

type BmsLearnerDbStats struct {
	LowAmpEffPct  float64 `json:"low_amp_eff_pct"`
	HighAmpEffPct float64 `json:"high_amp_eff_pct"`
	OverallEffPct float64 `json:"overall_eff_pct"`
	BalancingMins float64 `json:"balancing_mins"`
	LatestRatedKm float64 `json:"latest_rated_km"`
	SampleCount   int     `json:"sample_count"`
}

type LearnedProfile struct {
	UpdatedAt         string    `json:"updated_at"`
	SampleHours       int       `json:"sample_hours"`
	HourlyBaseKw      []float64 `json:"hourly_base_kw"`
	QuietAvgKw        float64   `json:"quiet_avg_kw"`
	MorningAvgKw      float64   `json:"morning_avg_kw"`
	QuietHeadroomKw   float64   `json:"quiet_headroom_kw"`
	MorningHeadroomKw float64   `json:"morning_headroom_kw"`
	LowAmpEffPct      float64   `json:"low_amp_eff_pct"`
	HighAmpEffPct     float64   `json:"high_amp_eff_pct"`
	OverallEffPct     float64   `json:"overall_eff_pct"`
	BalancingMins     float64   `json:"balancing_mins"`
	LatestRatedKm     float64   `json:"latest_rated_km"`
	SampleCount       int       `json:"sample_count"`
}

type BmsChargePoint struct {
	Ts    string  `json:"ts"`
	Label string  `json:"label"`
	SoC   int     `json:"soc"`
	Kw    float64 `json:"kw"`
	Amps  int     `json:"amps"`
}

type ActiveBmsSession struct {
	Active     bool             `json:"active"`
	StartAt    string           `json:"start_at"`
	StartSoC   int              `json:"start_soc"`
	CurrentSoC int              `json:"current_soc"`
	ElapsedMin float64          `json:"elapsed_min"`
	AddedKwh   float64          `json:"added_kwh"`
	PowerKw    float64          `json:"power_kw"`
	CurrentA   int              `json:"current_a"`
	VoltageV   int              `json:"voltage_v"`
	Points     []BmsChargePoint `json:"points"`
}

type BmsLiveResponse struct {
	Active         bool             `json:"active"`
	StartAt        string           `json:"start_at,omitempty"`
	StartSoC       int              `json:"start_soc"`
	CurrentSoC     int              `json:"current_soc"`
	ElapsedMin     float64          `json:"elapsed_min"`
	AddedKwh       float64          `json:"added_kwh"`
	RemainingKwh   float64          `json:"remaining_kwh"`
	PowerKw        float64          `json:"power_kw"`
	CurrentA       int              `json:"current_a"`
	VoltageV       int              `json:"voltage_v"`
	GridW          float64          `json:"grid_w"`
	PvW            float64          `json:"pv_w"`
	HomeBaseW      float64          `json:"home_base_w"`
	Phase          string           `json:"phase"`
	ProjectedEnd   string           `json:"projected_end,omitempty"`
	ScheduleTarget string           `json:"schedule_target,omitempty"`
	EstCostSoFar   float64          `json:"est_cost_so_far"`
	Points         []BmsChargePoint `json:"points"`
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
	TargetSoC         int      `json:"target_soc"`
	StartSoCEstimate  float64  `json:"start_soc_estimate"`
	DrainKwhNeeded    float64  `json:"drain_kwh_needed"`
	DrainKmNeeded     float64  `json:"drain_km_needed"`
	DrainClimateHours float64  `json:"drain_climate_hours"`
	WallKwhNeeded     float64  `json:"wall_kwh_needed"`
	EstSolarKwh       float64  `json:"est_solar_kwh"`
	EstGridKwh        float64  `json:"est_grid_kwh"`
	EstCostEur        float64  `json:"est_cost_eur"`
	EstDurationHours  float64  `json:"est_duration_hours"`
	ColdBufferPct     float64  `json:"cold_buffer_pct"`
	OutsideTempC      *float64 `json:"outside_temp_c,omitempty"`
	IdleHoursAt100    float64  `json:"idle_hours_at_100"`
	IdleWarning       string   `json:"idle_warning,omitempty"`
	AdviceLines       []string `json:"advice_lines"`
}

type BmsScheduleState struct {
	Status           string   `json:"status"` // "idle" | "scheduled" | "paused" | "cancelled"
	Mode             string   `json:"mode"`   // "accept" | "manual"
	SolarStartISO    string   `json:"solar_start_iso"`
	BoostStartISO    string   `json:"boost_start_iso"`
	TargetEndISO     string   `json:"target_end_iso"`
	TargetSoC        int      `json:"target_soc,omitempty"`
	EstimatedCostEur *float64 `json:"estimated_cost_eur,omitempty"`
	Paused           bool     `json:"paused"`
	UpdatedAt        string   `json:"updated_at"`
	LastWebhookOK    bool     `json:"last_webhook_ok"`
	LastWebhookErr   string   `json:"last_webhook_err,omitempty"`
}

type BmsCalibrationResponse struct {
	Status            string             `json:"status"` // "calibrated" | "due_soon" | "due_routine" | "due"
	DaysSinceDeep     *int               `json:"days_since_deep"`
	DaysSince100      *int               `json:"days_since_100"`
	NextRoutineInDays int                `json:"next_routine_in_days"`
	NextDeepInDays    int                `json:"next_deep_in_days"`
	NeedDeepDrain     bool               `json:"need_deep_drain"`
	CurrentSoC        int                `json:"current_soc"`
	PackCapacityKwh   float64            `json:"pack_capacity_kwh"`
	AvgWhPerKm        float64            `json:"avg_wh_per_km"`
	EffectiveGridKw   float64            `json:"effective_grid_kw"`
	Config            BmsConfig          `json:"config"`
	Learned           LearnedProfile     `json:"learned"`
	SolarUpdatedAt    string             `json:"solar_updated_at"`
	V2C               SolarV2C           `json:"v2c"`
	Tariff            SolarTariff        `json:"tariff"`
	Days              []BmsDayProjection `json:"days"`
	Proposal          BmsProposal        `json:"proposal"`
	CarState          string             `json:"car_state"`
	TodayDrivenKm     float64            `json:"today_driven_km"`
	SentryActive      bool               `json:"sentry_active"`
	DrivingMode       string             `json:"driving_mode"`
	AvgDailyKm        float64            `json:"avg_daily_km"`
	CoastSummary      string             `json:"coast_summary"`
	Schedule          BmsScheduleState   `json:"schedule"`
}

func defaultBmsConfig() BmsConfig {
	return BmsConfig{
		IcpLimitKw:          4.1,
		HouseBaseWatts:      600,
		FvMinBaseWatts:      1250,
		CadenceDays:         30,
		RoutineIntervalDays: 30,
		DeepIntervalDays:    90,
		DeepSocTarget:       20,
		MaxIdleHoursAt100:   2.0,
		AcEfficiencyPct:     90.0,
		UseLearnedProfile:   true,
		UseCustomPrices:     false,
		PriceP1:             0.171,
		PriceP2:             0.104,
		PriceP3:             0.080,
		TripTargetISO:       "",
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
		var savedMap map[string]any
		_ = json.Unmarshal(data, &savedMap)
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
				cfg.RoutineIntervalDays = saved.CadenceDays
			}
			if saved.RoutineIntervalDays >= 7 {
				cfg.RoutineIntervalDays = saved.RoutineIntervalDays
				cfg.CadenceDays = saved.RoutineIntervalDays
			}
			if saved.DeepIntervalDays >= 14 {
				cfg.DeepIntervalDays = saved.DeepIntervalDays
			}
			if _, ok := savedMap["use_learned_profile"]; ok {
				cfg.UseLearnedProfile = saved.UseLearnedProfile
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

func loadBmsLearner() BmsLearnerFile {
	out := BmsLearnerFile{
		QuietAvgKw:   0.35,
		MorningAvgKw: 1.50,
	}
	p := econFilePath("bms_learner.json")
	if data, err := os.ReadFile(p); err == nil {
		_ = json.Unmarshal(data, &out)
	}
	return out
}

func loadBmsDebriefRaw() json.RawMessage {
	p := econFilePath("bms_debrief.json")
	if data, err := os.ReadFile(p); err == nil && len(bytes.TrimSpace(data)) > 0 {
		return json.RawMessage(data)
	}
	return json.RawMessage(`{"latest":null,"history":[]}`)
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

// estDailySolarSurplus estimates net PV kWh available to the car across 10:00..16:00
// after subtracting the learned daytime house load (laundry, dryer, cooking, boiler).
// easterSunday computes Western Easter Sunday (Anonymous Gregorian Computus).
func easterSunday(year int) time.Time {
	a := year % 19
	b := year / 100
	c := year % 100
	d := b / 4
	e := b % 4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i := c / 4
	k := c % 4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	month := time.Month((h + l - 7*m + 114) / 31)
	day := ((h + l - 7*m + 114) % 31) + 1
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

func isSpanishHoliday(t time.Time) bool {
	md := t.Format("01-02")
	switch md {
	case "01-01", "01-06", "05-01", "08-15", "10-12", "11-01", "12-06", "12-08", "12-25":
		return true
	}
	// Movable national holiday: Good Friday (Viernes Santo = Easter Sunday - 2 days)
	goodFriday := easterSunday(t.Year()).AddDate(0, 0, -2)
	return md == goodFriday.Format("01-02")
}

// solarWindow returns (sunrise + 2.5h, sunset - 30m) in local time for Madrid/Valdemoro
// (40.19N, -3.68E) using the NOAA solar zenith equation (90.833 deg).
// Grounded in 5 years of ShellyEM export statistics (Dec 2021 - Dec 2026).
func solarWindow(day time.Time, loc *time.Location) (time.Time, time.Time) {
	const latDeg = 40.19
	const lonDeg = -3.68
	const startOffsetMins = 150.0 // sunrise + 2.5h
	const endOffsetMins = 30.0    // sunset - 30m

	d := time.Date(day.Year(), day.Month(), day.Day(), 12, 0, 0, 0, loc)
	_, tzOffsetSec := d.Zone()
	tzHours := float64(tzOffsetSec) / 3600.0
	n := float64(d.YearDay())
	gamma := 2.0 * math.Pi / 365.0 * (n - 1.0)
	eqtime := 229.18 * (0.000075 + 0.001868*math.Cos(gamma) - 0.032077*math.Sin(gamma) -
		0.014615*math.Cos(2*gamma) - 0.040849*math.Sin(2*gamma))
	decl := 0.006918 - 0.399912*math.Cos(gamma) + 0.070257*math.Sin(gamma) -
		0.006758*math.Cos(2*gamma) + 0.000907*math.Sin(2*gamma) -
		0.002697*math.Cos(3*gamma) + 0.00148*math.Sin(3*gamma)

	latRad := latDeg * math.Pi / 180.0
	cosHa := (math.Cos(90.833*math.Pi/180.0)/(math.Cos(latRad)*math.Cos(decl))) - math.Tan(latRad)*math.Tan(decl)
	if cosHa < -1 {
		cosHa = -1
	} else if cosHa > 1 {
		cosHa = 1
	}
	haDeg := math.Acos(cosHa) * 180.0 / math.Pi
	sunriseUTC := 720.0 - 4.0*(lonDeg+haDeg) - eqtime
	sunsetUTC := 720.0 - 4.0*(lonDeg-haDeg) - eqtime

	startTotal := int(math.Round(sunriseUTC + tzHours*60.0 + startOffsetMins))
	sh, sm := startTotal/60, startTotal%60
	if sh < 8 {
		sh, sm = 8, 0
	}
	if sh > 12 {
		sh, sm = 12, 0
	}

	endTotal := int(math.Round(sunsetUTC + tzHours*60.0 - endOffsetMins))
	eh, em := endTotal/60, endTotal%60
	if eh < 15 {
		eh, em = 15, 0
	}
	if eh > 22 {
		eh, em = 22, 0
	}

	return time.Date(day.Year(), day.Month(), day.Day(), sh, sm, 0, 0, loc),
		time.Date(day.Year(), day.Month(), day.Day(), eh, em, 0, 0, loc)
}

func solarSunset(day time.Time, loc *time.Location) time.Time {
	_, end := solarWindow(day, loc)
	return end
}

func daytimeGridRate(t time.Time, tariff SolarTariff) float64 {
	if t.Weekday() == time.Saturday || t.Weekday() == time.Sunday || isSpanishHoliday(t) {
		return tariff.P3Valley
	}
	// 10:30-14:00 (3.5h) is P1, 14:00-17:30 (3.5h) is P2
	return 0.5*tariff.P1Peak + 0.5*tariff.P2Flat
}

func estDailySolarSurplus(f SolarDayForecast, hourlyBaseKw []float64, useLearned bool) (surplusKwh float64, daytimeHouseKwh float64) {
	pv := f.PeakHoursKwh
	if pv <= 0 {
		pv = f.Kwh * 0.85
	}
	if pv <= 1.0 {
		return 0, 0
	}
	weights := [7]float64{0.09, 0.14, 0.19, 0.21, 0.17, 0.12, 0.08}
	for i, w := range weights {
		h := 10 + i
		baseKw := 0.65
		if useLearned && len(hourlyBaseKw) == 24 {
			baseKw = hourlyBaseKw[h]
		}
		daytimeHouseKwh += baseKw
		pvKw := pv * w
		if pvKw > baseKw {
			surplusKwh += pvKw - baseKw
		}
	}
	return surplusKwh, daytimeHouseKwh
}

func buildBmsCalibration(facts BmsDbFacts, cfg BmsConfig, solar SolarData, sched BmsScheduleState, learnerFile BmsLearnerFile, learnerDb BmsLearnerDbStats, tripOverride string, sentryParam string, drivingParam string, targetSoC int) BmsCalibrationResponse {
	if targetSoC < 50 || targetSoC > 100 {
		targetSoC = 100
	}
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

	isDeepDue := daysSinceDeep == nil || *daysSinceDeep >= cfg.DeepIntervalDays
	isRoutineDue := daysSince100 == nil || *daysSince100 >= cfg.RoutineIntervalDays
	nextRoutineIn := 0
	if daysSince100 != nil && *daysSince100 < cfg.RoutineIntervalDays {
		nextRoutineIn = cfg.RoutineIntervalDays - *daysSince100
	}
	nextDeepIn := 0
	if daysSinceDeep != nil && *daysSinceDeep < cfg.DeepIntervalDays {
		nextDeepIn = cfg.DeepIntervalDays - *daysSinceDeep
	}

	status := "calibrated"
	if isDeepDue {
		status = "due"
	} else if isRoutineDue {
		status = "due_routine"
	} else if nextRoutineIn <= 5 || nextDeepIn <= 5 {
		status = "due_soon"
	}

	quietAvg := learnerFile.QuietAvgKw
	if quietAvg <= 0 {
		quietAvg = 0.35
	}
	morningAvg := learnerFile.MorningAvgKw
	if morningAvg <= 0 {
		morningAvg = 1.50
	}
	learned := LearnedProfile{
		UpdatedAt:         learnerFile.UpdatedAt,
		SampleHours:       learnerFile.SampleHours,
		HourlyBaseKw:      learnerFile.HourlyBaseKw,
		QuietAvgKw:        math.Round(quietAvg*100) / 100,
		MorningAvgKw:      math.Round(morningAvg*100) / 100,
		QuietHeadroomKw:   math.Round(math.Max(1.4, cfg.IcpLimitKw-quietAvg)*100) / 100,
		MorningHeadroomKw: math.Round(math.Max(1.4, cfg.IcpLimitKw-morningAvg)*100) / 100,
		LowAmpEffPct:      learnerDb.LowAmpEffPct,
		HighAmpEffPct:     learnerDb.HighAmpEffPct,
		OverallEffPct:     learnerDb.OverallEffPct,
		BalancingMins:     learnerDb.BalancingMins,
		LatestRatedKm:     learnerDb.LatestRatedKm,
		SampleCount:       learnerDb.SampleCount,
	}

	effectiveGridKw := math.Max(1.4, cfg.IcpLimitKw-(cfg.HouseBaseWatts/1000.0))
	if cfg.UseLearnedProfile {
		effectiveGridKw = learned.QuietHeadroomKw
	}
	effPct := cfg.AcEfficiencyPct
	if cfg.UseLearnedProfile && learnerDb.HighAmpEffPct >= 78 && learnerDb.HighAmpEffPct <= 99 {
		effPct = learnerDb.HighAmpEffPct
	}
	coldBufferPct := 0.0
	if facts.OutsideTempC != nil {
		if *facts.OutsideTempC < 8.0 {
			coldBufferPct = 6.0
		} else if *facts.OutsideTempC < 12.0 {
			coldBufferPct = 3.0
		}
	}
	acEff := math.Max(0.75, math.Min(0.98, effPct/100.0))
	if coldBufferPct > 0 {
		acEff = math.Max(0.72, acEff*(1.0-coldBufferPct/100.0))
	}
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
		startIdx := 1
		if targetSoC < 100 && len(days) > 0 {
			_, todaySunset := solarWindow(now, loc)
			remSolToday := days[0].SolcastKwh - days[0].ActualKwh
			if todaySunset.Sub(now) >= 90*time.Minute && remSolToday >= 2.5 {
				startIdx = 0
			}
		}
		for i := startIdx; i < len(days); i++ {
			d := days[i]
			// Next day or same-day drive usability (so battery doesn't sit at 100%)
			driveKm := d.ProjectedDriveKm
			if i+1 < len(days) && days[i+1].ProjectedDriveKm > driveKm {
				driveKm = days[i+1].ProjectedDriveKm
			}
			// Prefer days after SoC naturally approaches DeepSocTarget, with weekend P3 valley + good Solcast
			prevSoC := float64(facts.CurrentSoC)
			if i > 0 {
				prevSoC = days[i-1].ProjectedEndSoC
			}
			socPenalty := math.Abs(prevSoC - float64(cfg.DeepSocTarget))
			dTime, _ := time.ParseInLocation("2006-01-02", d.Date, loc)
			score := 0.0
			if d.IsWeekend || isSpanishHoliday(dTime) {
				score += 35.0
			}
			if targetSoC < 100 {
				// For partial top-ups, cap usable solar at what this charge actually needs
				// so remaining sun today isn't penalized against a full day tomorrow.
				daySol := d.SolcastKwh
				if i == 0 {
					daySol = math.Max(0, d.SolcastKwh-d.ActualKwh)
				}
				needWall := math.Max(0, (float64(targetSoC)-float64(facts.CurrentSoC))/100.0*packKwh/acEff)
				if needWall > 0 && daySol > needWall {
					daySol = needWall
				}
				score += daySol * 1.4
			} else {
				score += d.SolcastKwh * 1.4
				if i > 0 {
					score += days[i-1].SolcastKwh * 1.1
				}
			}
			score += math.Min(30.0, driveKm*0.6)
			if targetSoC >= 100 {
				// Deep-drain target only matters for 100% BMS calibrations
				score -= socPenalty * 0.9
			} else {
				// For partial top-ups, prefer the soonest equally good sunny P3 window
				score -= float64(i) * 1.5
			}
			// In Normal (driving) mode, avoid letting a partial charge wait if SoC drops below 20%
			if targetSoC < 100 && drivingMode != "parked" && prevSoC < 20.0 {
				score -= 120.0 + (20.0-prevSoC)*5.0
			}
			if score > bestScore {
				bestScore = score
				bestIdx = i
			}
		}
		days[bestIdx].Recommended = true
		dDate, _ := time.ParseInLocation("2006-01-02", days[bestIdx].Date, loc)
		endHour, endMin := 11, 30
		if targetSoC < 100 && dDate.Weekday() != time.Saturday && dDate.Weekday() != time.Sunday && !isSpanishHoliday(dDate) && days[bestIdx].SolcastKwh < 9.5 {
			endHour, endMin = 8, 0
		}
		targetTime = time.Date(dDate.Year(), dDate.Month(), dDate.Day(), endHour, endMin, 0, 0, loc)
	} else {
		tDate := targetTime.Format("2006-01-02")
		for i := range days {
			if days[i].Date == tDate {
				days[i].Recommended = true
			}
		}
	}

	// Only include drain-to-deep-target if a deep 100% calibration is due
	needDeepDrain := isDeepDue && targetSoC >= 100
	startSoC := float64(facts.CurrentSoC)
	if needDeepDrain && float64(cfg.DeepSocTarget) < startSoC {
		startSoC = float64(cfg.DeepSocTarget)
	}
	drainKwh := math.Max(0, (float64(facts.CurrentSoC)-startSoC)/100.0*packKwh)
	drainKm := (drainKwh * 1000.0) / whPerKm
	drainClimateH := drainKwh / 2.8 // ~2.8 kW parked climate/camp mode

	// Compute energy required for startSoC -> targetSoC
	battKwhNeeded := math.Max(0, (float64(targetSoC)-startSoC)/100.0*packKwh)
	wallKwhNeeded := battKwhNeeded / acEff

	// Finish using learned balancing buffer (only needed for 100% LFP calibration)
	balMins := 0.0
	if targetSoC >= 100 {
		balMins = 30.0
		if cfg.UseLearnedProfile && learnerDb.BalancingMins >= 15 && learnerDb.BalancingMins <= 45 {
			balMins = learnerDb.BalancingMins
		}
	}
	chargeEnd := targetTime.Add(-time.Duration(math.Round(balMins)) * time.Minute)
	if chargeEnd.Before(now.Add(1 * time.Hour)) {
		chargeEnd = now.Add(time.Duration(math.Ceil(wallKwhNeeded/effectiveGridKw)) * time.Hour)
		if targetTime.Before(chargeEnd) {
			targetTime = chargeEnd
		}
	}

	fvMinBaseKw := math.Max(0.6, cfg.FvMinBaseWatts/1000.0)
	var solarStart, sunset, boostStart time.Time
	var solarForecast SolarDayForecast
	estSolarKwh := 0.0
	gridBaseSolarKwh := 0.0
	remainingGridKwh := 0.0
	daytimeHouseKwh := 0.0
	solarDaysUsed := 0
	sameDaySolarOnly := false

	if targetSoC < 100 && battKwhNeeded > 0.2 {
		// Adaptive 1 / 2 / 3-day planner for partial top-ups:
		// First check if a single sunny daytime FV+Min window on targetTime's day covers the whole charge.
		tDayStr := targetTime.Format("2006-01-02")
		tFc := solarByDate[tDayStr]
		tSurplus, tHouse := estDailySolarSurplus(tFc, learnerFile.HourlyBaseKw, cfg.UseLearnedProfile)
		tStart, tSunset := solarWindow(targetTime, loc)
		sameDayEnd := tSunset
		if hasTrip && targetTime.Before(sameDayEnd) {
			sameDayEnd = targetTime
		}
		remDayH := 7.0
		if tStart.Before(now) {
			remDayH = math.Max(0, sameDayEnd.Sub(now).Hours())
			tSurplus = tSurplus * math.Min(1.0, remDayH/7.0)
		} else if sameDayEnd.Before(tSunset) {
			remDayH = math.Max(0, sameDayEnd.Sub(tStart).Hours())
			tSurplus = tSurplus * math.Min(1.0, remDayH/7.0)
		}
		singleDayCap := tSurplus + remDayH*fvMinBaseKw

		if tSunset.After(now) && sameDayEnd.After(tStart) && wallKwhNeeded <= singleDayCap {
			sameDaySolarOnly = true
			solarDaysUsed = 1
			solarForecast = tFc
			daytimeHouseKwh = tHouse
			solarStart = tStart
			if solarStart.Before(now) {
				solarStart = now
			}
			sunset = tSunset
			estSolarKwh = math.Min(wallKwhNeeded, tSurplus)
			gridBaseSolarKwh = math.Max(0, wallKwhNeeded-estSolarKwh)
			remainingGridKwh = 0
			avgKw := fvMinBaseKw + (estSolarKwh / 5.5)
			durH := math.Max(1.0, math.Min(7.0, wallKwhNeeded/avgKw))
			chargeEnd = solarStart.Add(time.Duration(math.Round(durH*60)) * time.Minute)
			if chargeEnd.After(tSunset) {
				chargeEnd = tSunset
			}
			if !hasTrip {
				targetTime = tSunset
				boostStart = tSunset
			} else {
				targetTime = chargeEnd
				boostStart = chargeEnd
			}
		} else {
			// Multi-day (up to 3 days) solar + FV+Min harvest leading up to chargeEnd, then P3 Boost for any remainder.
			anchorDay := chargeEnd.AddDate(0, 0, -1)
			if chargeEnd.Hour() >= 15 {
				anchorDay = chargeEnd
			}
			remNeed := wallKwhNeeded
			earliestStart := time.Time{}
			for offset := 0; offset < 3 && remNeed > 0.5; offset++ {
				d := anchorDay.AddDate(0, 0, -offset)
				dStart, dSunset := solarWindow(d, loc)
				if !dSunset.After(now) {
					break
				}
				fc := solarByDate[d.Format("2006-01-02")]
				surp, houseKwh := estDailySolarSurplus(fc, learnerFile.HourlyBaseKw, cfg.UseLearnedProfile)
				if offset == 0 {
					solarForecast = fc
					daytimeHouseKwh = houseKwh
					sunset = dSunset
				}
				if surp <= 0.3 && offset > 0 {
					break
				}
				availSurp := surp
				if dStart.Before(now) {
					availSurp = surp * math.Max(0, math.Min(1.0, dSunset.Sub(now).Hours()/7.0))
				}
				useSol := math.Min(remNeed, availSurp)
				winH := dSunset.Sub(dStart).Hours()
				if dStart.Before(now) {
					winH = math.Max(0, dSunset.Sub(now).Hours())
				}
				useBase := math.Min(math.Max(0, remNeed-useSol), winH*fvMinBaseKw)
				estSolarKwh += useSol
				gridBaseSolarKwh += useBase
				remNeed = math.Max(0, remNeed-useSol-useBase)
				solarDaysUsed++
				earliestStart = dStart
			}
			if !earliestStart.IsZero() {
				solarStart = earliestStart
			} else {
				solarStart, sunset = solarWindow(anchorDay, loc)
			}
			remainingGridKwh = math.Max(0, wallKwhNeeded-estSolarKwh-gridBaseSolarKwh)
		}
	} else {
		// 100% BMS Calibration: continuous single-shot solar afternoon -> overnight P3 Boost
		solarDay := chargeEnd.AddDate(0, 0, -1)
		if chargeEnd.Hour() >= 15 {
			solarDay = chargeEnd
		}
		solarForecast = solarByDate[solarDay.Format("2006-01-02")]
		solarStart, sunset = solarWindow(solarDay, loc)
		if solarStart.Before(chargeEnd) && sunset.After(now) {
			surp, houseKwh := estDailySolarSurplus(solarForecast, learnerFile.HourlyBaseKw, cfg.UseLearnedProfile)
			daytimeHouseKwh = houseKwh
			estSolarKwh = math.Min(wallKwhNeeded*0.5, surp)
			if estSolarKwh > 0.2 {
				solarDaysUsed = 1
				solarWinH := sunset.Sub(solarStart).Hours()
				if solarWinH > 0 {
					gridBaseSolarKwh = math.Min(wallKwhNeeded-estSolarKwh, solarWinH*fvMinBaseKw)
				}
			}
		}
		remainingGridKwh = math.Max(0, wallKwhNeeded-estSolarKwh-gridBaseSolarKwh)
	}

	if !sameDaySolarOnly {
		// Walk backward in 15m steps using learned 24h hourly house base load when available
		if cfg.UseLearnedProfile && len(learnerFile.HourlyBaseKw) == 24 && remainingGridKwh > 0 {
			rem := remainingGridKwh
			cur := chargeEnd
			for iter := 0; iter < 160 && rem > 0; iter++ {
				cur = cur.Add(-15 * time.Minute)
				baseKw := learnerFile.HourlyBaseKw[cur.Hour()]
				availKw := math.Max(1.4, math.Min(cfg.IcpLimitKw-baseKw, 3.8))
				rem -= availKw * 0.25
			}
			boostStart = cur
		} else {
			boostHours := remainingGridKwh / effectiveGridKw
			boostStart = chargeEnd.Add(-time.Duration(boostHours * float64(time.Hour)))
		}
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
	}

	totalGridKwh := gridBaseSolarKwh + remainingGridKwh
	// Real P1/P2/P3 pricing (weekends + Spanish national holidays are all-day P3)
	boostRate := tariff.P3Valley
	if chargeEnd.Weekday() != time.Saturday && chargeEnd.Weekday() != time.Sunday && !isSpanishHoliday(chargeEnd) {
		boostRate = tariff.P3Valley*0.75 + tariff.P2Flat*0.25
	}
	solarBaseRate := daytimeGridRate(solarStart, tariff)
	if solarDaysUsed > 1 {
		solarBaseRate = 0.5*daytimeGridRate(solarStart, tariff) + 0.5*daytimeGridRate(chargeEnd, tariff)
	}
	estCost := gridBaseSolarKwh*solarBaseRate + remainingGridKwh*boostRate
	totalHours := chargeEnd.Sub(solarStart).Hours()
	if totalHours < 0 {
		totalHours = wallKwhNeeded / effectiveGridKw
	}
	idleH := targetTime.Sub(chargeEnd).Hours()
	if idleH < 0 {
		idleH = 0
	}

	idleWarn := ""
	if targetSoC >= 100 && idleH > cfg.MaxIdleHoursAt100 {
		idleWarn = fmt.Sprintf("Finishes %.1fh before departure (target <= %.1fh to avoid sitting at 100%%).", idleH, cfg.MaxIdleHoursAt100)
	}

	title := "Monthly 100% Calibration Window"
	if targetSoC < 100 {
		title = fmt.Sprintf("Best %d%% Charge Window", targetSoC)
	} else if needDeepDrain {
		title = "Quarterly Deep BMS Calibration"
	}
	if hasTrip {
		title = fmt.Sprintf("Trip Plan: %d%% by %s", targetSoC, targetTime.Format("Mon 15:04"))
	}

	var advice []string
	stepNum := 1
	if needDeepDrain && drainKwh > 0.5 {
		advice = append(advice,
			fmt.Sprintf("1. Drop from %d%% to %d%%: drive ~%.0f km, or run Climate/Sentry for ~%.1fh while parked.", facts.CurrentSoC, int(startSoC), drainKm, drainClimateH),
			fmt.Sprintf("2. Let the car sleep 1 to 3 hours at %d%% or lower so the battery calibrates.", int(startSoC)),
		)
		stepNum = 3
	}
	if battKwhNeeded <= 0.2 {
		advice = []string{fmt.Sprintf("Car is already at %d%% (target %d%%). No charging needed.", facts.CurrentSoC, targetSoC)}
	} else {
		if estSolarKwh > 0.3 {
			daysNote := ""
			if solarDaysUsed > 1 {
				daysNote = fmt.Sprintf(" across %d days", solarDaysUsed)
			}
			houseNote := ""
			if daytimeHouseKwh > 0.5 {
				houseNote = fmt.Sprintf(" after ~%.1f kWh daytime house load", daytimeHouseKwh)
			}
			advice = append(advice, fmt.Sprintf("%d. Start FV + Min on %s%s to capture ~%.1f kWh net solar surplus (%.1f kWh forecast%s).", stepNum, solarStart.Format("Mon 15:04"), daysNote, estSolarKwh, solarForecast.Kwh, houseNote))
			stepNum++
		}
		if remainingGridKwh <= 0.2 {
			if solarDaysUsed > 1 {
				p1LimW := 650
				if tariff.P1Peak > 0 && tariff.P3Valley > 0 {
					p1LimW = int(math.Round(math.Min(900, 1390.0*tariff.P3Valley/tariff.P1Peak)))
				}
				p2LimW := 900
				if tariff.P2Flat > 0 && tariff.P3Valley > 0 {
					p2LimW = int(math.Round(math.Min(900, 1390.0*tariff.P3Valley/tariff.P2Flat)))
				}
				advice = append(advice, fmt.Sprintf("%d. Pauses on Grid import (P1 >%dW · P2 >%dW) or low PV (<600W); resumes on export (<-1200W) or PV >1900W & export <-800W (20m cooldown, no overnight drain) until %d%% around %s.", stepNum, p1LimW, p2LimW, targetSoC, chargeEnd.Format("Mon 15:04")))
			} else {
				advice = append(advice, fmt.Sprintf("%d. No overnight Boost needed. FV + Min finishes at %d%% around %s (tops up from grid if sun falls short).", stepNum, targetSoC, chargeEnd.Format("Mon 15:04")))
			}
		} else {
			advice = append(advice, fmt.Sprintf("%d. Switch to Boost at %s (%.1f kW quiet headroom) for the remaining %.1f kWh to reach %d%% by %s.", stepNum, boostStart.Format("Mon 15:04"), effectiveGridKw, remainingGridKwh, targetSoC, chargeEnd.Format("Mon 15:04")))
		}
	}

	// Compute planned SoC trajectory (anchor to active saved schedule when scheduled/running)
	planSoC := float64(facts.CurrentSoC)
	targetDateStr := targetTime.Format("2006-01-02")
	solarDateStr := solarStart.Format("2006-01-02")
	planTargetSoC := float64(targetSoC)
	if (sched.Status == "scheduled" || sched.Status == "running") && len(sched.SolarStartISO) >= 10 && len(sched.TargetEndISO) >= 10 && sched.TargetSoC > 0 {
		solarDateStr = sched.SolarStartISO[:10]
		targetDateStr = sched.TargetEndISO[:10]
		planTargetSoC = float64(sched.TargetSoC)
		for i := range days {
			days[i].Recommended = (days[i].Date == targetDateStr)
		}
	}
	for i := range days {
		d := &days[i]
		drivePct := (d.ProjectedDriveKm * whPerKm / 1000.0) / packKwh * 100.0
		if d.Date < solarDateStr {
			planSoC = math.Max(startSoC, planSoC-drivePct)
			if i+1 < len(days) && days[i+1].Date == solarDateStr {
				planSoC = startSoC
			}
		} else if d.Date >= solarDateStr && d.Date < targetDateStr {
			if solarDaysUsed > 1 && planTargetSoC < 100 {
				stepPct := (planTargetSoC - startSoC) / float64(solarDaysUsed)
				planSoC = math.Min(planTargetSoC, planSoC+math.Max(0, stepPct))
			} else {
				addedPct := ((estSolarKwh + gridBaseSolarKwh) * acEff / packKwh) * 100.0
				planSoC = math.Min(planTargetSoC, startSoC+addedPct)
			}
		} else if d.Date == targetDateStr {
			planSoC = math.Max(planSoC, planTargetSoC)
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
		Status:            status,
		DaysSinceDeep:     daysSinceDeep,
		DaysSince100:      daysSince100,
		NextRoutineInDays: nextRoutineIn,
		NextDeepInDays:    nextDeepIn,
		NeedDeepDrain:     needDeepDrain,
		CurrentSoC:        facts.CurrentSoC,
		PackCapacityKwh:   math.Round(packKwh*10) / 10,
		AvgWhPerKm:        math.Round(whPerKm),
		EffectiveGridKw:   math.Round(effectiveGridKw*100) / 100,
		Config:            cfg,
		Learned:           learned,
		SolarUpdatedAt:    solar.UpdatedAt,
		V2C:             solar.V2C,
		Tariff:          tariff,
		Days:            days,
		Proposal: BmsProposal{
			Title:             title,
			RecommendedDate:   targetTime.Format("2006-01-02"),
			SolarStartISO:     solarStart.Format(time.RFC3339),
			BoostStartISO:     boostStart.Format(time.RFC3339),
			TargetEndISO:      targetTime.Format(time.RFC3339),
			TargetSoC:         targetSoC,
			StartSoCEstimate:  startSoC,
			DrainKwhNeeded:    math.Round(drainKwh*10) / 10,
			DrainKmNeeded:     math.Round(drainKm),
			DrainClimateHours: math.Round(drainClimateH*10) / 10,
			WallKwhNeeded:     math.Round(wallKwhNeeded*10) / 10,
			EstSolarKwh:       math.Round(estSolarKwh*10) / 10,
			EstGridKwh:        math.Round(totalGridKwh*10) / 10,
			EstCostEur:        math.Round(estCost*100) / 100,
			EstDurationHours:  math.Round(totalHours*10) / 10,
			ColdBufferPct:     coldBufferPct,
			OutsideTempC:      facts.OutsideTempC,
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

func buildBmsLive(facts BmsDbFacts, cfg BmsConfig, solar SolarData, sched BmsScheduleState, sess ActiveBmsSession, learnerFile BmsLearnerFile, learnerDb BmsLearnerDbStats) BmsLiveResponse {
	out := BmsLiveResponse{
		Active:         sess.Active,
		StartAt:        sess.StartAt,
		StartSoC:       sess.StartSoC,
		CurrentSoC:     sess.CurrentSoC,
		ElapsedMin:     sess.ElapsedMin,
		AddedKwh:       sess.AddedKwh,
		PowerKw:        sess.PowerKw,
		CurrentA:       sess.CurrentA,
		VoltageV:       sess.VoltageV,
		GridW:          solar.Live.GridW,
		PvW:            solar.Live.PvW,
		HomeBaseW:      solar.Live.HomeBaseW,
		Phase:          solar.V2C.Profile,
		ScheduleTarget: sched.TargetEndISO,
		Points:         sess.Points,
	}
	if !sess.Active {
		return out
	}
	packKwh := facts.PackCapacityKwh
	if packKwh <= 0 {
		packKwh = 60.0
	}
	effPct := cfg.AcEfficiencyPct
	if cfg.UseLearnedProfile && learnerDb.HighAmpEffPct >= 78 && learnerDb.HighAmpEffPct <= 99 {
		effPct = learnerDb.HighAmpEffPct
	}
	acEff := math.Max(0.75, math.Min(0.98, effPct/100.0))
	targetSoC := 100.0
	if sched.Status != "idle" && sched.TargetSoC >= 50 && sched.TargetSoC <= 100 {
		targetSoC = float64(sched.TargetSoC)
	}
	remBattKwh := math.Max(0, (targetSoC-float64(sess.CurrentSoC))/100.0*packKwh)
	remWallKwh := remBattKwh / acEff
	out.RemainingKwh = math.Round(remWallKwh*10) / 10

	// Estimate realistic finish time using hourly learned headroom + Boost transition
	loc := madridLoc()
	cur := time.Now().In(loc)
	boostAt, hasBoost := parseTripTarget(sched.BoostStartISO, loc)
	rem := remWallKwh
	for i := 0; i < 160 && rem > 0; i++ {
		rateKw := math.Max(1.3, sess.PowerKw)
		if (hasBoost && !cur.Before(boostAt)) || solar.V2C.Profile == "Boost" {
			baseKw := cfg.HouseBaseWatts / 1000.0
			if len(learnerFile.HourlyBaseKw) == 24 {
				baseKw = learnerFile.HourlyBaseKw[cur.Hour()]
			}
			rateKw = math.Max(1.4, math.Min(cfg.IcpLimitKw-baseKw, 3.8))
		}
		rem -= rateKw * 0.25
		cur = cur.Add(15 * time.Minute)
	}
	out.ProjectedEnd = cur.Format(time.RFC3339)

	// Rough cost so far based on current tariff valley rate
	rate := solar.Tariff.P3Valley
	if rate <= 0 {
		rate = 0.08
	}
	out.EstCostSoFar = math.Round((sess.AddedKwh/acEff)*rate*100) / 100
	return out
}
