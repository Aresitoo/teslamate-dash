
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

export type Window = { from?: string; to?: string }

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
}
