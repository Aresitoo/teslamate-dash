import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type Activity, type AppConfig, type Car, type EconomicsData, type Summary, type Window } from './api'
import { daysAgo, isoDay, rangeLabel, type RangeKey } from './format'
import { loc } from './localization'
import Header from './components/Header'
import KpiGrid from './components/KpiGrid'
import ActivityFeed from './components/ActivityFeed'
import SelectionBar from './components/SelectionBar'
import MapView, { type MapHandle } from './components/MapView'
import DetailPanel from './components/DetailPanel'
import BmsDetailPane, { toLocalInput } from './components/BmsDetailPane'
import { BmsCalibrationResponse, BmsConfig } from './api'
import TripSummary from './components/TripSummary'

const FEED_LIMIT = 200

export type TypeFilter = 'all' | 'drive' | 'charge'

function computeWindow(range: RangeKey, from: string, to: string): Window {
  switch (range) {
    case 'all':
      return {}
    case '1y':
      return { from: isoDay(daysAgo(365)) }
    case '90d':
      return { from: isoDay(daysAgo(90)) }
    case '30d':
      return { from: isoDay(daysAgo(30)) }
    case 'custom':
      return { from, to }
  }
}

export type Theme = 'dark' | 'light'

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('tc-theme') === 'light' ? 'light' : 'dark',
  )
  const [cars, setCars] = useState<Car[]>([])
  const [carId, setCarId] = useState<number | null>(null)

  const [range, setRange] = useState<RangeKey>('all')
  const [applied, setApplied] = useState({ from: isoDay(daysAgo(18)), to: isoDay(new Date()) })

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [hideHomeDest, setHideHomeDest] = useState(false)
  const [hideZeroKwh, setHideZeroKwh] = useState(true)
  const [onlyUnpriced, setOnlyUnpriced] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  const handleSelectActivity = (id: string) => {
    const target = activities.find((a) => a.id === id)
    if (!target) return

    if (typeFilter !== 'all' && typeFilter !== target.kind) {
      setTypeFilter('all')
    }

    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current)
    }
    setHighlightId(id)
    setDetailId(id)

    window.setTimeout(() => {
      const el = document.getElementById('activity-row-' + id)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 60)

    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightId(null)
    }, 2800)
  }
  const [selected, setSelected] = useState<string[]>([])
  const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
  const qpView = urlParams?.get('view')
  const qpPane = urlParams?.get('pane')
  const openCharge = qpView === 'bms' || qpView === 'charge'
  const initialView: 'telemetry' | 'economics' | 'insights' | 'charge' =
    openCharge ? 'charge' : qpView === 'economics' ? 'economics' : 'telemetry'
  const initialInsightTab: 'scatter' | 'sources' | 'coverage' | 'standby' = 'sources'
  const initialPane: 'session' | 'forecast' | 'manual' | 'settings' | null =
    qpPane === 'session' || qpPane === 'forecast' || qpPane === 'manual' || qpPane === 'settings' ? qpPane : null
  const [activeView, setActiveView] = useState<'telemetry' | 'economics' | 'insights' | 'charge'>(initialView)
  const bmsActive = activeView === 'charge'
  const [mobileView, setMobileView] = useState<'dashboard' | 'charge' | 'map'>(openCharge ? 'charge' : 'dashboard')
  const [bmsPaneTab, setBmsPaneTab] = useState<'session' | 'forecast' | 'manual' | 'settings' | null>(initialPane)
  const [bmsData, setBmsData] = useState<BmsCalibrationResponse | null>(null)
  const [bmsLoading, setBmsLoading] = useState(false)
  const [bmsErr, setBmsErr] = useState<string | null>(null)
  const [bmsTripInput, setBmsTripInput] = useState('')
  const [bmsTargetSoc, setBmsTargetSoc] = useState(100)
  const [bmsSentrySim, setBmsSentrySim] = useState<'auto' | 'on' | 'off'>('auto')
  const [bmsDrivingSim, setBmsDrivingSim] = useState<'auto' | 'parked'>('auto')
  const [bmsBusy, setBmsBusy] = useState(false)
  const [bmsToast, setBmsToast] = useState<string | null>(null)

  const flashBms = (msg: string) => {
    setBmsToast(msg)
    window.setTimeout(() => setBmsToast(null), 3500)
  }

  const loadBms = async (trip?: string, sentry = bmsSentrySim, driving = bmsDrivingSim, targetSoc = bmsTargetSoc) => {
    setBmsLoading(true)
    setBmsErr(null)
    try {
      const res = await api.calibration(carId, trip, sentry, driving, targetSoc)
      setBmsData(res)
      if (trip === undefined) {
        if (res.config.trip_target_iso) {
          setBmsTripInput(toLocalInput(res.config.trip_target_iso))
        } else if ((res.schedule.status === 'scheduled' || res.schedule.status === 'paused') && res.schedule.target_end_iso) {
          setBmsTripInput(toLocalInput(res.schedule.target_end_iso))
          if (res.schedule.target_soc && res.schedule.target_soc >= 50 && res.schedule.target_soc <= 100 && res.schedule.target_soc !== targetSoc) {
            setBmsTargetSoc(res.schedule.target_soc)
          }
        } else {
          setBmsTripInput('')
        }
      }
    } catch (e) {
      setBmsErr(e instanceof Error ? e.message : 'Failed loading BMS coach')
    } finally {
      setBmsLoading(false)
    }
  }

  useEffect(() => {
    if (bmsActive && !bmsData) {
      void loadBms()
    }
    if (!bmsActive && bmsPaneTab) {
      setBmsPaneTab(null)
    }
    if (!bmsActive) return
    const timer = window.setInterval(() => {
      void loadBms(bmsTripInput, bmsSentrySim, bmsDrivingSim, bmsTargetSoc)
    }, 30000)
    return () => window.clearInterval(timer)
  }, [bmsActive, carId, bmsTripInput, bmsSentrySim, bmsDrivingSim, bmsTargetSoc])

  const handleSaveBmsConfig = async (cfg: BmsConfig) => {
    setBmsBusy(true)
    try {
      await api.saveBmsConfig({ ...cfg, trip_target_iso: bmsTripInput })
      await loadBms(bmsTripInput)
      flashBms('Settings saved')
    } catch (e) {
      flashBms(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBmsBusy(false)
    }
  }

  const handleDispatchBmsSchedule = async (
    action: 'accept' | 'manual' | 'pause' | 'resume' | 'cancel' | 'restore',
    manualTimes?: { solar: string; boost: string; end: string },
  ) => {
    if (!bmsData) return
    setBmsBusy(true)
    try {
      const payload =
        action === 'manual' && manualTimes
          ? {
              action,
              title: bmsData.proposal.title,
              solar_start_iso: manualTimes.solar ? new Date(manualTimes.solar).toISOString() : bmsData.proposal.solar_start_iso,
              boost_start_iso: manualTimes.boost ? new Date(manualTimes.boost).toISOString() : bmsData.proposal.boost_start_iso,
              target_end_iso: manualTimes.end ? new Date(manualTimes.end).toISOString() : bmsData.proposal.target_end_iso,
              target_soc: bmsTargetSoc,
              estimated_cost_eur: bmsData.proposal.est_cost_eur,
              est_solar_kwh: bmsData.proposal.est_solar_kwh,
              est_grid_kwh: bmsData.proposal.est_grid_kwh,
              est_duration_hours: bmsData.proposal.est_duration_hours,
              cold_buffer_pct: bmsData.proposal.cold_buffer_pct,
            }
          : {
              action,
              title: bmsData.proposal.title,
              solar_start_iso: bmsData.proposal.solar_start_iso,
              boost_start_iso: bmsData.proposal.boost_start_iso,
              target_end_iso: bmsData.proposal.target_end_iso,
              target_soc: bmsTargetSoc,
              estimated_cost_eur: bmsData.proposal.est_cost_eur,
              est_solar_kwh: bmsData.proposal.est_solar_kwh,
              est_grid_kwh: bmsData.proposal.est_grid_kwh,
              est_duration_hours: bmsData.proposal.est_duration_hours,
              cold_buffer_pct: bmsData.proposal.cold_buffer_pct,
            }
      const sched = await api.dispatchBmsSchedule(payload)
      setBmsData({ ...bmsData, schedule: sched })
      if (action === 'cancel' || action === 'restore') {
        setBmsTripInput('')
        void loadBms('', bmsSentrySim, bmsDrivingSim, bmsTargetSoc)
      }
      flashBms(sched.last_webhook_ok ? `Schedule ${action} sent to HA` : `Saved (${sched.last_webhook_err || 'HA webhook offline'})`)
    } catch (e) {
      flashBms(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBmsBusy(false)
    }
  }

  const [detailId, setDetailId] = useState<string | null>(null)
  const [showTrip, setShowTrip] = useState(false)
  // Shift-click range-select: the last plainly-clicked row is the anchor.
  const anchorRef = useRef<number | null>(null)
  // ?sel=d1,c2 from a shared link is applied once, after the feed loads.
  const pendingShareRef = useRef<string[] | null>(
    new URLSearchParams(location.search).get('sel')?.split(',').filter(Boolean) ?? null,
  )
  // Without a shared link, the server's featured selection (demo mode's
  // showcase trip) is preselected once on the first feed load.
  const featuredDoneRef = useRef(false)

  const [summary, setSummary] = useState<Summary | null>(null)
  const [lifetimeSummary, setLifetimeSummary] = useState<Summary | null>(null)
  const [economics, setEconomics] = useState<EconomicsData | null>(null)
  const [activities, setActivities] = useState<Activity[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [fitVersion, setFitVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const mapRef = useRef<MapHandle>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('tc-theme', theme)
  }, [theme])

  useEffect(() => {
    Promise.all([api.config(), api.cars()])
      .then(([cfg, cs]) => {
        setConfig(cfg)
        document.title = cfg.title
        setCars(cs)
        setCarId(cs.length ? cs[0].id : null)
      })
      .catch((e) => setError(String(e)))
  }, [])

  const win = useMemo(
    () => computeWindow(range, applied.from, applied.to),
    [range, applied],
  )

  // Fetch the summary plus the FULL feed for the range: the first page renders
  // immediately, then older pages stream in until the range is exhausted, so
  // All / 1Y really show everything. Each page is cursor-keyed (before=) and
  // served from the backend's short TTL cache on repeat visits.
  useEffect(() => {
    if (!config) return
    let stale = false
    setError(null)
    setHistoryLoading(true)
    ;(async () => {
      try {
        const [s, first] = await Promise.all([api.summary(carId, win), api.activities(carId, win)])
        if (stale) return
        setSummary(s)
        setActivities(first)
        setFitVersion((v) => v + 1)
        if (pendingShareRef.current) {
          setSelected(pendingShareRef.current)
          pendingShareRef.current = null
          featuredDoneRef.current = true
        } else if (!featuredDoneRef.current) {
          featuredDoneRef.current = true
          if (config.featured_sel?.length) setSelected(config.featured_sel)
        }

        let all = first
        let page = first
        while (page.length === FEED_LIMIT) {
          const more = await api.activities(carId, win, page[page.length - 1].date)
          if (stale) return
          const seen = new Set(all.map((a) => a.id))
          const fresh = more.filter((a) => !seen.has(a.id))
          if (!fresh.length) break
          all = [...all, ...fresh]
          setActivities(all)
          page = more
        }
        if (all.length > first.length) setFitVersion((v) => v + 1)
      } catch (e) {
        if (!stale) setError(String(e))
      } finally {
        if (!stale) setHistoryLoading(false)
      }
    })()
    return () => {
      stale = true
    }
  }, [config, carId, win])

  useEffect(() => {
    if (carId != null) {
      api.summary(carId, {}).then(setLifetimeSummary).catch(() => {})
    }
  }, [carId])

  useEffect(() => {
    api.economics().then(setEconomics).catch(() => {})
  }, [])

  // Periodic background refresh (every 60s) and on window focus for live updates
  useEffect(() => {
    if (!config) return
    const refresh = async () => {
      try {
        const [s, first, econ] = await Promise.all([
          api.summary(carId, win),
          api.activities(carId, win),
          api.economics(),
        ])
        setSummary(s)
        setEconomics(econ)
        if (first && first.length > 0) {
          setActivities((prev) => {
            const seen = new Set(prev.map((a) => a.id))
            const newOnes = first.filter((a) => !seen.has(a.id))
            if (newOnes.length > 0) {
              return [...newOnes, ...prev]
            }
            return prev
          })
        }
      } catch {
        // silent background refresh catch
      }
    }
    const timer = setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [config, carId, win])

  const units = config?.units ?? 'km'

  // Global filters (type + hide home/destination) drive both list and map.
  const filtered = useMemo(
    () =>
      activities.filter((a) => {
        if (onlyUnpriced) return a.kind === 'charge' && a.costState === 'unknown'
        if (typeFilter === 'drive' && a.kind !== 'drive') return false
        if (typeFilter === 'charge' && a.kind !== 'charge') return false
        if (hideHomeDest && a.kind === 'charge' && (a.category === 'home' || a.category === 'destination'))
          return false
        if (hideZeroKwh && a.kind === 'charge' && a.costState !== 'active' && (a.kWh ?? 0) === 0)
          return false
        return true
      }),
    [activities, typeFilter, hideHomeDest, hideZeroKwh, onlyUnpriced],
  )

  // Selection isolates the map: any selection means only those activities show.
  const selSet = useMemo(() => new Set(selected), [selected])
  const visibleSelection = useMemo(() => filtered.filter((a) => selSet.has(a.id)), [filtered, selSet])
  const mapActs = visibleSelection.length ? visibleSelection : filtered
  const hasSel = visibleSelection.length > 0

  const nDrives = visibleSelection.filter((a) => a.kind === 'drive').length
  const nCharges = visibleSelection.filter((a) => a.kind === 'charge').length
  const selKm = visibleSelection.reduce((t, a) => t + (a.km ?? 0), 0)
  const selParts: string[] = []
  if (nDrives) selParts.push(loc('driveCount', { count: nDrives }))
  if (nCharges) selParts.push(loc('chargeCount', { count: nCharges }))
  const selSummary = selParts.join(' · ') || loc('nothingSelected')

  // Plain click toggles one row and sets the anchor; shift-click adds the
  // whole anchor→target range to the selection (additive).
  const toggle = (id: string, idx: number, shift: boolean) => {
    if (shift && anchorRef.current != null && anchorRef.current < filtered.length) {
      const lo = Math.min(anchorRef.current, idx)
      const hi = Math.max(anchorRef.current, idx)
      const rangeIds = filtered.slice(lo, hi + 1).map((a) => a.id)
      setSelected((cur) => Array.from(new Set([...cur, ...rangeIds])))
      return
    }
    anchorRef.current = idx
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }
  const allSelected = filtered.length > 0 && filtered.every((a) => selSet.has(a.id))

  const openDetail = (id: string) => {
    setDetailId(id)
    setShowTrip(false)
  }
  const stepDetail = (dir: number) => {
    const i = filtered.findIndex((a) => a.id === detailId)
    if (i < 0 || !filtered.length) return
    setDetailId(filtered[(i + dir + filtered.length) % filtered.length].id)
  }
  const panelOpen = detailId != null || showTrip

  // Trip itinerary wants chronological order (feed is newest first).
  const tripActs = useMemo(
    () => [...visibleSelection].sort((a, b) => a.date.localeCompare(b.date)),
    [visibleSelection],
  )

  const pickCar = (id: number) => {
    if (id === carId) return
    setCarId(id)
    setSelected([])
    setDetailId(null)
    setShowTrip(false)
    anchorRef.current = null
  }

  if (!config) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', color: 'var(--muted)', fontSize: 13 }}>
        {error ?? loc('loading')}
      </div>
    )
  }

  return (
    <div className="app-shell">
      <Header
        cars={cars}
        carId={carId}
        onPickCar={pickCar}
        range={range}
        onPickRange={setRange}
        applied={applied}
        onApplyCustom={(from, to) => {
          setApplied({ from, to })
          setRange('custom')
        }}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      <div className="app-main" data-mobile-view={mobileView}>
        <aside className="app-sidebar">
          <KpiGrid
            summary={summary}
            lifetimeSummary={lifetimeSummary}
            economics={economics}
            units={units}
            label={rangeLabel(range, applied.from, applied.to, activities)}
            activities={activities}
            onSelectActivity={handleSelectActivity}
            initialView={initialView}
            activeView={activeView}
            onViewChange={(v) => {
              setActiveView(v)
              if (v === 'charge') setMobileView('charge')
              else if (mobileView === 'charge') setMobileView('dashboard')
            }}
            initialInsightTab={initialInsightTab}
            onFilterUnpriced={() => {
              setTypeFilter('charge')
              setHideZeroKwh(false)
              setOnlyUnpriced(true)
            }}
            carId={carId}
            bmsState={{
              data: bmsData,
              loading: bmsLoading,
              err: bmsErr,
              tripInput: bmsTripInput,
              targetSoc: bmsTargetSoc,
              drivingSim: bmsDrivingSim,
              onDrivingSimChange: (d) => {
                setBmsDrivingSim(d)
                void loadBms(bmsTripInput, bmsSentrySim, d, bmsTargetSoc)
              },
              busy: bmsBusy,
              toast: bmsToast,
              onTripInputChange: setBmsTripInput,
              onTargetSocChange: (soc) => {
                setBmsTargetSoc(soc)
                void loadBms(bmsTripInput, bmsSentrySim, bmsDrivingSim, soc)
              },
              onRecalc: (trip) => void loadBms(trip, bmsSentrySim, bmsDrivingSim, bmsTargetSoc),
              onOpenPane: (tab) => {
                setDetailId(null)
                setShowTrip(false)
                setBmsPaneTab(tab)
              },
              onDispatchSchedule: (action) => void handleDispatchBmsSchedule(action),
            }}
          />
          {!bmsActive && (
          <ActivityFeed
            activities={filtered}
            selected={selSet}
            detailId={detailId}
            highlightId={highlightId}
            onToggle={toggle}
            onOpen={openDetail}
            typeFilter={typeFilter}
            onTypeFilter={setTypeFilter}
            hideHomeDest={hideHomeDest}
            onToggleHide={() => setHideHomeDest((v) => !v)}
            hideZeroKwh={hideZeroKwh}
            onToggleHideZero={() => setHideZeroKwh((v) => !v)}
            onlyUnpriced={onlyUnpriced}
            onClearUnpriced={() => setOnlyUnpriced(false)}
            allSelected={allSelected}
            onToggleSelectAll={() =>
              setSelected(allSelected ? [] : filtered.map((a) => a.id))
            }
            historyLoading={historyLoading}
            error={error}
          />
          )}
          {!bmsActive && (
          <SelectionBar
            hasSel={hasSel}
            summary={selSummary}
            km={selKm}
            units={units}
            onClear={() => setSelected([])}
            onFocus={() => mapRef.current?.focusVisible()}
            onTrip={() => {
              setShowTrip(true)
              setDetailId(null)
            }}
          />
          )}
        </aside>

        <div className="app-map-wrap">
        <MapView
          ref={mapRef}
          styleUrl={config.map_style_url}
          allActivities={activities}
          fitVersion={fitVersion}
          visible={mapActs}
          loading={historyLoading}
          hasSelection={hasSel}
          showBadge={hasSel && !panelOpen}
          selSummary={selSummary}
          units={units}
          detailId={detailId}
          panelOpen={panelOpen}
          onOpenDetail={openDetail}
        />
        </div>
          {bmsPaneTab != null && bmsData != null && detailId == null && (
            <BmsDetailPane
              data={bmsData}
              initialTab={bmsPaneTab}
              busy={bmsBusy}
              sentrySim={bmsSentrySim}
              drivingSim={bmsDrivingSim}
              onChangeSim={(s, d) => {
                setBmsSentrySim(s)
                setBmsDrivingSim(d)
                void loadBms(bmsTripInput, s, d)
              }}
              onClose={() => setBmsPaneTab(null)}
              onSaveConfig={handleSaveBmsConfig}
              onDispatchSchedule={handleDispatchBmsSchedule}
            />
          )}
          {detailId != null && (
            <DetailPanel
              key={detailId}
              id={detailId}
              units={units}
              economics={economics}
              onClose={() => setDetailId(null)}
              onPrev={() => stepDetail(-1)}
              onNext={() => stepDetail(1)}
            />
          )}
          {showTrip && (
            <TripSummary
              acts={tripActs}
              units={units}
              economics={economics}
              onClose={() => setShowTrip(false)}
              onFitRoute={() => mapRef.current?.focusVisible()}
              selectedIds={selected}
            />
          )}
      </div>

      <nav className="mobile-view-toggle" aria-label="View switch">
        <button
          type="button"
          data-active={mobileView === 'dashboard'}
          onClick={() => {
            setMobileView('dashboard')
            if (activeView === 'charge') setActiveView('telemetry')
          }}
        >
          Dashboard
        </button>
        <button
          type="button"
          data-active={mobileView === 'charge'}
          onClick={() => {
            setMobileView('charge')
            setActiveView('charge')
          }}
        >
          ⚡ Charge
        </button>
        <button
          type="button"
          data-active={mobileView === 'map'}
          onClick={() => {
            setMobileView('map')
            requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
          }}
        >
          Map
        </button>
      </nav>
    </div>
  )
}
