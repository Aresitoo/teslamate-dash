package main

import (
	"encoding/json"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"
)

const (
	feedDefaultLimit = 200
	feedMaxLimit     = 1000
	cacheTTL         = 3 * time.Minute
	cacheMaxEntries  = 200
)

func registerAPI(mux *http.ServeMux, s Store, cfg Config) {
	cache := newRespCache()

	mux.HandleFunc("/api/economics", func(w http.ResponseWriter, r *http.Request) {
		paths := []string{"/econ/economics.json", "./econ/economics.json", "../econ/economics.json"}
		for _, p := range paths {
			if data, err := os.ReadFile(p); err == nil {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(data)
				return
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"generated_at":           time.Now().UTC().Format(time.RFC3339),
			"fuel_price_gasolina_95": 1.569,
			"currency":               "EUR",
			"baselines": map[string]float64{
				"compact": 4.5,
				"saloon":  6.0,
				"suv":     7.5,
			},
			"default_baseline": "saloon",
			"vehicle": map[string]any{
				"gross_price": 36050.0,
				"grants":      8150.0,
				"net_price":   27900.0,
			},
		})
	})

	mux.HandleFunc("/api/config", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"title":         cfg.Title,
			"units":         cfg.Units,
			"map_style_url": cfg.MapStyleURL,
			"demo":          cfg.Demo,
			"featured_sel":  s.Featured(),
		})
	})

	mux.HandleFunc("/api/cars", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.Cars(r.Context())
		respond(w, v, err)
	})

	// The DB is append-only history, so summary and activities are cached
	// briefly per exact query.

	mux.HandleFunc("/api/standby", func(w http.ResponseWriter, r *http.Request) {
		if v, ok := cache.get(r.URL.RequestURI()); ok {
			respond(w, v, nil)
			return
		}
		v, err := s.Standby(r.Context(), parseRange(r))
		if err == nil {
			cache.put(r.URL.RequestURI(), v)
		}
		respond(w, v, err)
	})

	mux.HandleFunc("/api/summary", func(w http.ResponseWriter, r *http.Request) {
		if v, ok := cache.get(r.URL.RequestURI()); ok {
			respond(w, v, nil)
			return
		}
		v, err := s.Summary(r.Context(), parseRange(r))
		if err == nil {
			cache.put(r.URL.RequestURI(), v)
		}
		respond(w, v, err)
	})

	mux.HandleFunc("/api/activities", func(w http.ResponseWriter, r *http.Request) {
		if v, ok := cache.get(r.URL.RequestURI()); ok {
			respond(w, v, nil)
			return
		}
		limit := feedDefaultLimit
		if n, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && n > 0 {
			limit = min(n, feedMaxLimit)
		}
		before := parseTime(r.URL.Query().Get("before"))
		v, err := s.Activities(r.Context(), parseRange(r), limit, before)
		if v == nil {
			v = []Activity{}
		}
		if err == nil {
			cache.put(r.URL.RequestURI(), v)
		}
		respond(w, v, err)
	})

	// Detail payload for one activity (drive series / charge curve).
	mux.HandleFunc("GET /api/calibration", func(w http.ResponseWriter, r *http.Request) {
		carID, _ := strconv.Atoi(r.URL.Query().Get("car_id"))
		if carID <= 0 {
			carID = 1
		}
		tripOverride := r.URL.Query().Get("trip_target")
		sentryParam := r.URL.Query().Get("sentry")
		drivingParam := r.URL.Query().Get("driving")
		facts, err := s.BmsFacts(r.Context(), carID, 20)
		if err != nil {
			respond(w, nil, err)
			return
		}
		bmsCfg := loadBmsConfig(facts)
		if bmsCfg.DeepSocTarget != 20 {
			if f2, err2 := s.BmsFacts(r.Context(), carID, bmsCfg.DeepSocTarget); err2 == nil {
				facts = f2
			}
		}
		solar := loadSolarData()
		sched := loadBmsSchedule()
		learnerFile := loadBmsLearner()
		learnerDb := s.BmsLearnerStats(r.Context(), carID)
		targetSoC, _ := strconv.Atoi(r.URL.Query().Get("target_soc"))
		if targetSoC < 50 || targetSoC > 100 {
			targetSoC = 100
		}
		resp := buildBmsCalibration(facts, bmsCfg, solar, sched, learnerFile, learnerDb, tripOverride, sentryParam, drivingParam, targetSoC)
		respond(w, resp, nil)
	})

	mux.HandleFunc("GET /api/bms-live", func(w http.ResponseWriter, r *http.Request) {
		carID, _ := strconv.Atoi(r.URL.Query().Get("car_id"))
		if carID <= 0 {
			carID = 1
		}
		facts, _ := s.BmsFacts(r.Context(), carID, 20)
		bmsCfg := loadBmsConfig(facts)
		solar := loadSolarData()
		sched := loadBmsSchedule()
		learnerFile := loadBmsLearner()
		learnerDb := s.BmsLearnerStats(r.Context(), carID)
		sess, _ := s.ActiveChargeSession(r.Context(), carID)
		respond(w, buildBmsLive(facts, bmsCfg, solar, sched, sess, learnerFile, learnerDb), nil)
	})

	mux.HandleFunc("GET /api/bms-debrief", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(loadBmsDebriefRaw())
	})

	mux.HandleFunc("/api/bms-config", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			facts, _ := s.BmsFacts(r.Context(), 1, 20)
			respond(w, loadBmsConfig(facts), nil)
			return
		}
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
			return
		}
		var req BmsConfig
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := saveJSONAtomic(econFilePath("bms_config.json"), req); err != nil {
			respond(w, nil, err)
			return
		}
		respond(w, req, nil)
	})

	mux.HandleFunc("POST /api/bms-schedule", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Action           string   `json:"action"` // accept | manual | pause | resume | cancel
			Title            string   `json:"title,omitempty"`
			SolarStartISO    string   `json:"solar_start_iso"`
			BoostStartISO    string   `json:"boost_start_iso"`
			TargetEndISO     string   `json:"target_end_iso"`
			TargetSoC        int      `json:"target_soc,omitempty"`
			EstimatedCostEur *float64 `json:"estimated_cost_eur,omitempty"`
			EstSolarKwh      *float64 `json:"est_solar_kwh,omitempty"`
			EstGridKwh       *float64 `json:"est_grid_kwh,omitempty"`
			EstDurationHours *float64 `json:"est_duration_hours,omitempty"`
			ColdBufferPct    *float64 `json:"cold_buffer_pct,omitempty"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		sched := loadBmsSchedule()
		nowStr := time.Now().UTC().Format(time.RFC3339)
		switch req.Action {
		case "accept", "manual":
			sched.Status = "scheduled"
			sched.Mode = req.Action
			sched.SolarStartISO = req.SolarStartISO
			sched.BoostStartISO = req.BoostStartISO
			sched.TargetEndISO = req.TargetEndISO
			if req.TargetSoC >= 50 && req.TargetSoC <= 100 {
				sched.TargetSoC = req.TargetSoC
			} else {
				sched.TargetSoC = 100
			}
			sched.EstimatedCostEur = req.EstimatedCostEur
			sched.Paused = false
		case "pause":
			sched.Status = "paused"
			sched.Paused = true
		case "resume":
			sched.Status = "scheduled"
			sched.Paused = false
		case "cancel", "restore":
			sched.Status = "idle"
			sched.Paused = false
			sched.SolarStartISO = ""
			sched.BoostStartISO = ""
			sched.TargetEndISO = ""
			sched.TargetSoC = 0
			sched.EstimatedCostEur = nil
		default:
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid action"})
			return
		}
		prevSched := loadBmsSchedule()
		sched.UpdatedAt = nowStr
		if err := saveJSONAtomic(econFilePath("bms_schedule.json"), sched); err != nil {
			respond(w, nil, err)
			return
		}
		if req.Action == "accept" || req.Action == "manual" {
			if err := saveJSONAtomic(econFilePath("bms_last_plan.json"), map[string]any{
				"saved_at":           nowStr,
				"mode":               req.Action,
				"title":              req.Title,
				"solar_start_iso":    sched.SolarStartISO,
				"boost_start_iso":    sched.BoostStartISO,
				"target_end_iso":     sched.TargetEndISO,
				"target_soc":         sched.TargetSoC,
				"est_cost_eur":       req.EstimatedCostEur,
				"est_solar_kwh":      req.EstSolarKwh,
				"est_grid_kwh":       req.EstGridKwh,
				"est_duration_hours": req.EstDurationHours,
				"cold_buffer_pct":    req.ColdBufferPct,
			}); err != nil {
				respond(w, nil, err)
				return
			}
		} else if req.Action == "cancel" || req.Action == "restore" {
			_ = os.Remove(econFilePath("bms_last_plan.json"))
		}
		ok, whErr := sendHAWebhook(cfg.HAWebhookURL, map[string]any{
			"action":          req.Action,
			"solar_start_iso": sched.SolarStartISO,
			"boost_start_iso": sched.BoostStartISO,
			"target_end_iso":  sched.TargetEndISO,
			"target_soc":      sched.TargetSoC,
			"paused":          sched.Paused,
		})
		if !ok && (req.Action == "pause" || req.Action == "resume") {
			sched.Status = prevSched.Status
			sched.Paused = prevSched.Paused
		}
		sched.LastWebhookOK = ok
		sched.LastWebhookErr = whErr
		_ = saveJSONAtomic(econFilePath("bms_schedule.json"), sched)
		respond(w, sched, nil)
	})

	mux.HandleFunc("GET /api/activities/{id}", func(w http.ResponseWriter, r *http.Request) {
		if v, ok := cache.get(r.URL.RequestURI()); ok {
			respond(w, v, nil)
			return
		}
		v, err := s.Detail(r.Context(), r.PathValue("id"))
		if err != nil {
			respond(w, nil, err)
			return
		}
		if v == nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "unknown activity"})
			return
		}
		cache.put(r.URL.RequestURI(), v)
		respond(w, v, nil)
	})
}

// parseRange reads ?car_id=&from=&to= as either YYYY-MM-DD or RFC3339.
// No window means all of time, which Summary treats specially.
func parseRange(r *http.Request) Range {
	now := time.Now()
	out := Range{From: time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC), To: now.Add(24 * time.Hour), AllTime: true}
	if v := parseTime(r.URL.Query().Get("from")); !v.IsZero() {
		out.From = v
		out.AllTime = false
	}
	if v := parseTime(r.URL.Query().Get("to")); !v.IsZero() {
		// A date-only "to" means "through that day", so push to the next midnight.
		out.To = v
		if v.Hour() == 0 && v.Minute() == 0 && v.Second() == 0 {
			out.To = v.Add(24 * time.Hour)
		}
	}
	if c := r.URL.Query().Get("car_id"); c != "" {
		if n, err := strconv.Atoi(c); err == nil {
			out.CarID = &n
		}
	}
	return out
}

func parseTime(s string) time.Time {
	if s == "" {
		return time.Time{}
	}
	for _, layout := range []string{time.RFC3339, "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t
		}
	}
	return time.Time{}
}

func respond(w http.ResponseWriter, v any, err error) {
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// respCache is a tiny TTL cache for JSON-able responses.
type respCache struct {
	mu sync.Mutex
	m  map[string]cacheEntry
}

type cacheEntry struct {
	v   any
	exp time.Time
}

func newRespCache() *respCache { return &respCache{m: map[string]cacheEntry{}} }

func (c *respCache) get(key string) (any, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.m[key]
	if !ok || time.Now().After(e.exp) {
		delete(c.m, key)
		return nil, false
	}
	return e.v, true
}

func (c *respCache) put(key string, v any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.m) >= cacheMaxEntries {
		now := time.Now()
		for k, e := range c.m {
			if now.After(e.exp) {
				delete(c.m, k)
			}
		}
		if len(c.m) >= cacheMaxEntries {
			c.m = map[string]cacheEntry{}
		}
	}
	c.m[key] = cacheEntry{v: v, exp: time.Now().Add(cacheTTL)}
}
