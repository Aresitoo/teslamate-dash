
export type StandbyDrain = {
  parked_hours: number
  total_kwh: number
  total_cost_eur: number
  home_sleep_hours: number
  home_sleep_kwh: number
  home_sleep_cost_eur: number
  away_sentry_hours: number
  away_sentry_kwh: number
  away_sentry_cost_eur: number
  avg_watts: number
  sessions_count: number
  home_rate_eur?: number
  away_rate_eur?: number
}

export type AppConfig = {
  title: string
  units: 'km' | 'mi'
  map_style_url: string
  demo: boolean
  featured_sel?: string[] | null
}

export type Car = { id: number; name: string; model?: string }

export type Deltas = {
  distance_km: number
  drives: number
  energy_kwh: number
  efficiency_wh_km: number
}

export type Summary = {
  distance_km: number
  drives: number
  energy_kwh: number
  cost_eur: number
  efficiency_wh_km: number
  sessions: number
  deltas: Deltas | null
  sparklines: {
    distance: number[]
    drives: number[]
    energy: number[]
    efficiency: number[]
  }
}

export type EconomicsData = {
  _documentation?: {
    formulas: Record<string, string>
    source: string
    security: string
  }
  generated_at: string
  price_source?: 'live' | 'fallback'
  fuel_price_gasolina_95: number
  fuel_price_updated_at?: string | null
  odometer_km?: number
  lifetime_charging_cost_eur?: number
  lifetime_energy_added_kwh?: number
  lifetime_charging_sessions?: number
  currency: string
  baselines: {
    compact: number
    saloon: number
    suv: number
  }
  default_baseline: string
  vehicle: {
    gross_price: number
    grants: number
    net_price: number
    bbva_monthly_cuota?: number
    bbva_nominal_rate?: number
    target_payoff_month?: string
    target_payoff_principal?: number
    interest_avoided?: number
    target_pace_km_mo?: number
  }
}

export type ChargeCategory = 'supercharger' | 'home' | 'destination'

export type Activity = {
  id: string
  kind: 'drive' | 'charge'
  category?: ChargeCategory
  title: string
  sub: string
  right: string
  date: string
  km?: number
  /** [lng, lat, speed_kmh] per point */
  coords?: number[][]
  /** [lng, lat] */
  pt?: number[]
  durMin: number
  socStart: number
  socEnd: number
  kWh: number
  avgKmh?: number
  maxKmh?: number
  effWhKm?: number
  peakKw?: number
  cost?: number
  costState?: 'paid' | 'solar' | 'free' | 'unknown'
  outsideTemp?: number
  ascent?: number
  descent?: number
}

export type SeriesPoint = { t: string; speed: number; soc: number }
export type CurvePoint = { soc: number; kw: number }

export type ActivityDetail = Activity & {
  series?: SeriesPoint[]
  curve?: CurvePoint[]
  avgKw?: number
  minKw?: number
  rangeAddedKm?: number
  ratePerKwh?: number
  energyUsed?: number
  chargerEff?: number
  chargerVoltage?: number
  chargerCurrent?: number
  chargerPhases?: number
  fastCharger?: boolean
  chargerBrand?: string
  chargerType?: string
  batteryHeater?: boolean
}


export interface BmsConfig {
  icp_limit_kw: number
  house_base_watts: number
  fv_min_base_watts: number
  cadence_days: number
  deep_soc_target: number
  max_idle_hours_at_100: number
  ac_efficiency_pct: number
  use_custom_prices: boolean
  price_p1: number
  price_p2: number
  price_p3: number
  trip_target_iso: string
}

export interface BmsDayProjection {
  date: string
  day_name: string
  projected_drive_km: number
  projected_end_soc: number
  planned_end_soc: number
  solcast_kwh: number
  condition?: string
  actual_kwh?: number
  is_weekend: boolean
  recommended: boolean
}

export interface BmsProposal {
  title: string
  recommended_date: string
  solar_start_iso: string
  boost_start_iso: string
  target_end_iso: string
  start_soc_estimate: number
  drain_kwh_needed: number
  drain_km_needed: number
  drain_climate_hours: number
  wall_kwh_needed: number
  est_solar_kwh: number
  est_grid_kwh: number
  est_cost_eur: number
  est_duration_hours: number
  idle_hours_at_100: number
  idle_warning?: string
  advice_lines: string[]
}

export interface BmsScheduleState {
  status: 'idle' | 'scheduled' | 'paused' | 'cancelled'
  mode: string
  solar_start_iso: string
  boost_start_iso: string
  target_end_iso: string
  paused: boolean
  updated_at: string
  last_webhook_ok: boolean
  last_webhook_err?: string
}

export interface BmsCalibrationResponse {
  status: 'optimal' | 'due_soon' | 'due'
  days_since_deep: number | null
  days_since_100: number | null
  current_soc: number
  pack_capacity_kwh: number
  avg_wh_per_km: number
  effective_grid_kw: number
  config: BmsConfig
  solar_updated_at: string
  v2c: {
    profile: string
    paused: boolean
    connected: boolean
    charging: boolean
    max_intensity_a: number
    car_charge_limit: number
    sentry_mode?: boolean
  }
  tariff: {
    current_price: number
    current_period: string
    p1_peak: number
    p2_flat: number
    p3_valley: number
  }
  car_state?: string
  today_driven_km?: number
  sentry_active?: boolean
  driving_mode?: string
  avg_daily_km?: number
  coast_summary?: string
  days: BmsDayProjection[]
  proposal: BmsProposal
  schedule: BmsScheduleState
}

export type Window = { from?: string; to?: string }

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json()
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json()
}

function query(carId: number | null, win: Window, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams()
  if (carId != null) p.set('car_id', String(carId))
  if (win.from) p.set('from', win.from)
  if (win.to) p.set('to', win.to)
  for (const [k, v] of Object.entries(extra)) p.set(k, v)
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const api = {
  config: () => get<AppConfig>('/api/config'),
  cars: () => get<Car[]>('/api/cars'),
  summary: (carId: number | null, win: Window) => get<Summary>(`/api/summary${query(carId, win)}`),
  activities: (carId: number | null, win: Window, before?: string) =>
    get<Activity[]>(`/api/activities${query(carId, win, before ? { before } : {})}`),
  detail: (id: string) => get<ActivityDetail>(`/api/activities/${encodeURIComponent(id)}`),
  economics: () => get<EconomicsData>('/api/economics'),
  standby: (carId: number | null, win: Window) => get<StandbyDrain>(`/api/standby${query(carId, win)}`),
  calibration: (carId: number | null, tripTarget?: string, sentry?: string, driving?: string) => {
    const p = new URLSearchParams()
    if (carId != null) p.set('car_id', String(carId))
    if (tripTarget) p.set('trip_target', tripTarget)
    if (sentry && sentry !== 'auto') p.set('sentry', sentry)
    if (driving && driving !== 'auto') p.set('driving', driving)
    const qs = p.toString()
    return get<BmsCalibrationResponse>(`/api/calibration${qs ? `?${qs}` : ''}`)
  },
  saveBmsConfig: (cfg: BmsConfig) => post<BmsConfig>('/api/bms-config', cfg),
  dispatchBmsSchedule: (payload: {
    action: string
    solar_start_iso: string
    boost_start_iso: string
    target_end_iso: string
  }) => post<BmsScheduleState>('/api/bms-schedule', payload),
}
