import { useState } from 'react'
import type { EconomicsData, Summary } from '../api'
import { fmtInt, kmToUnit } from '../format'
import { loc } from '../localization'

type Props = {
  summary: Summary | null
  lifetimeSummary?: Summary | null
  economics?: EconomicsData | null
  units: 'km' | 'mi'
  label: string
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const w = 70
  const h = 26
  if (!values.length) return <svg width={w} height={h} />
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * w},${h - 4 - ((v - min) / span) * (h - 8)}`)
    .join(' ')
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none">
      <polyline points={pts} stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Delta({ value, invert }: { value: number | undefined; invert?: boolean }) {
  if (value === undefined || value === 0 || !isFinite(value)) return <div style={{ fontSize: 11 }}>&nbsp;</div>
  const up = value > 0
  const good = invert ? !up : up
  return (
    <div style={{ fontSize: 11, color: good ? '#3ecf8e' : 'var(--muted-2)', fontFamily: "'JetBrains Mono',monospace" }}>
      {up ? '▲' : '▼'} {fmtInt(Math.abs(value))}
    </div>
  )
}

export default function KpiGrid({ summary, lifetimeSummary, economics, units, label }: Props) {
  const [view, setView] = useState<'telemetry' | 'economics'>('telemetry')
  const [baseline, setBaseline] = useState<'compact' | 'saloon' | 'suv'>('saloon')

  const s = summary
  const effFactor = units === 'mi' ? 1.60934 : 1

  // Economics computations
  const gasPrice = economics?.fuel_price_gasolina_95 ?? 1.569
  const baselines = economics?.baselines ?? { compact: 4.5, saloon: 6.0, suv: 7.5 }
  const baselineL = baselines[baseline] ?? 6.0
  const vehicleNetPrice = economics?.vehicle?.net_price ?? 27900.0

  // For all-time view, use true vehicle odometer from positions/HA if available
  const isAllTime = !s?.deltas
  const km = isAllTime && economics?.odometer_km ? economics.odometer_km : (s?.distance_km ?? 0)
  const costEur = s?.cost_eur ?? (economics?.lifetime_charging_cost_eur ?? 0)
  const petrolL = (km / 100) * baselineL
  const gasCost = petrolL * gasPrice
  const netSaved = Math.max(0, gasCost - costEur)
  const co2Kg = petrolL * 2.31
  const co2Val = co2Kg >= 1000 ? (co2Kg / 1000).toFixed(2) : fmtInt(Math.round(co2Kg))
  const co2Unit = co2Kg >= 1000 ? 't' : 'kg'

  // Cost per 100 km comparison
  const teslaCostPer100 = km > 0 ? (costEur / km) * 100 : null
  const gasCostPer100 = baselineL * gasPrice
  const cheaperPct = teslaCostPer100 != null && gasCostPer100 > 0 ? Math.max(0, ((gasCostPer100 - teslaCostPer100) / gasCostPer100) * 100) : null

  // Amortization progress
  const lifeKm = economics?.odometer_km ?? (lifetimeSummary?.distance_km ?? (s?.distance_km ?? km))
  const lifeCost = economics?.lifetime_charging_cost_eur ?? (lifetimeSummary?.cost_eur ?? costEur)
  const lifePetrolL = (lifeKm / 100) * baselineL
  const lifeGasCost = lifePetrolL * gasPrice
  const totalSaved = Math.max(0, lifeGasCost - lifeCost)
  const recoupedPct = vehicleNetPrice > 0 ? (totalSaved / vehicleNetPrice) * 100 : 0

  // Staleness check: flagged if using fallback, missing timestamp, or price is >24h old
  const isStale = economics
    ? economics.price_source === 'fallback' ||
      !economics.fuel_price_updated_at ||
      Date.now() - new Date(economics.fuel_price_updated_at).getTime() > 24 * 3600 * 1000
    : false

  const cards = [
    {
      name: loc('distance'),
      value: s ? fmtInt(kmToUnit(s.distance_km, units)) : '—',
      unit: units,
      delta: s?.deltas ? kmToUnit(s.deltas.distance_km, units) : undefined,
      invert: false,
      spark: s?.sparklines.distance ?? [],
      color: '#5f7fd6',
    },
    {
      name: loc('drives'),
      value: s ? fmtInt(s.drives) : '—',
      unit: '',
      delta: s?.deltas?.drives,
      invert: false,
      spark: s?.sparklines.drives ?? [],
      color: '#5f7fd6',
    },
    {
      name: loc('energy'),
      value: s ? fmtInt(s.energy_kwh) : '—',
      unit: 'kWh',
      delta: s?.deltas?.energy_kwh,
      invert: false,
      spark: s?.sparklines.energy ?? [],
      color: '#3ecf8e',
    },
    {
      name: loc('efficiency'),
      value: s ? fmtInt(s.efficiency_wh_km * effFactor) : '—',
      unit: `Wh/${units}`,
      delta: s?.deltas ? s.deltas.efficiency_wh_km * effFactor : undefined,
      invert: true,
      spark: s?.sparklines.efficiency ?? [],
      color: '#5f7fd6',
    },
  ]

  return (
    <div style={{ flex: '0 0 auto', padding: '16px 20px 14px' }}>
      {/* Top Bar: View Switcher and Range Label */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ display: 'flex', background: 'var(--chip)', padding: 2, borderRadius: 8, border: '1px solid var(--border)' }}>
          <button
            onClick={() => setView('telemetry')}
            style={{
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: view === 'telemetry' ? 'var(--card)' : 'transparent',
              color: view === 'telemetry' ? 'var(--text-strong)' : 'var(--muted)',
              cursor: 'pointer',
              boxShadow: view === 'telemetry' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            {loc('telemetry')}
          </button>
          <button
            onClick={() => setView('economics')}
            style={{
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: view === 'economics' ? 'var(--card)' : 'transparent',
              color: view === 'economics' ? 'var(--text-strong)' : 'var(--muted)',
              cursor: 'pointer',
              boxShadow: view === 'economics' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            {loc('economics')}
          </button>
        </div>
        <div style={{ fontSize: 10.5, fontFamily: "'JetBrains Mono',monospace", color: 'var(--muted-3)', background: 'var(--chip)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 8px' }}>
          {label}
        </div>
      </div>

      {view === 'telemetry' ? (
        /* Incumbent 4-card Telemetry Grid */
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11 }}>
          {cards.map((c) => (
            <div key={c.name} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: '14px 14px 12px' }}>
              <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 8 }}>{c.name}</div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 23, fontWeight: 600, color: 'var(--text-strong)', letterSpacing: '-0.01em' }}>
                {c.value}
                {c.unit && <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 4 }}>{c.unit}</span>}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 9 }}>
                <Delta value={c.delta} invert={c.invert} />
                <Sparkline values={c.spark} color={c.color} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Economics & Savings Grid */
        <div>
          {/* Subheader: Gas 95 price & staleness indicator */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, fontSize: 11 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
              <span>{loc('gas95')}:</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 600, color: '#f59e0b' }}>
                {gasPrice.toFixed(3)} €/L
              </span>
            </div>
            {isStale ? (
              <span style={{ color: '#f59e0b', fontSize: 10, background: 'rgba(245,158,11,0.12)', padding: '2px 6px', borderRadius: 4, border: '1px solid rgba(245,158,11,0.3)' }}>
                {loc('staleData')}
              </span>
            ) : (
              <span style={{ fontSize: 10, color: 'var(--muted-3)', fontFamily: "'JetBrains Mono',monospace" }}>
                MITECO Synced
              </span>
            )}
          </div>

          {/* Baseline ICE selector */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {(['compact', 'saloon', 'suv'] as const).map((b) => {
              const l100 = baselines[b]
              const isSelected = baseline === b
              return (
                <button
                  key={b}
                  onClick={() => setBaseline(b)}
                  style={{
                    flex: 1,
                    padding: '6px 4px',
                    fontSize: 10.5,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: isSelected ? '1px solid #3ecf8e' : '1px solid var(--border)',
                    background: isSelected ? 'rgba(62,207,142,0.12)' : 'var(--card)',
                    color: isSelected ? '#3ecf8e' : 'var(--muted)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    fontFamily: "'JetBrains Mono',monospace",
                    transition: 'all 0.15s ease',
                  }}
                >
                  {l100}L {b === 'saloon' ? '★ ' : ''}{b.charAt(0).toUpperCase() + b.slice(1)}
                </button>
              )
            })}
          </div>

          {/* Running Cost Comparison Bar */}
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
              <span style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em' }}>
                Cost / 100 km
              </span>
              {cheaperPct != null ? (
                <span style={{ fontSize: 11, fontWeight: 700, color: '#3ecf8e', background: 'rgba(62,207,142,0.15)', padding: '2px 7px', borderRadius: 6 }}>
                  {cheaperPct.toFixed(1)}% {loc('cheaper')}
                </span>
              ) : (
                <span style={{ fontSize: 11, color: 'var(--muted-3)' }}>—</span>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontFamily: "'JetBrains Mono',monospace" }}>
              <div>
                <span style={{ color: 'var(--muted)' }}>Tesla: </span>
                <span style={{ fontWeight: 600, color: 'var(--text-strong)' }}>
                  {teslaCostPer100 != null ? `${teslaCostPer100.toFixed(2)} €` : '—'}
                </span>
              </div>
              <div>
                <span style={{ color: 'var(--muted)' }}>Gas 95: </span>
                <span style={{ fontWeight: 600, color: '#f59e0b' }}>{gasCostPer100.toFixed(2)} €</span>
              </div>
            </div>
          </div>

          {/* 4 Period Metric Cards (2x2) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
            {/* Net Money Saved */}
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px' }}>
              <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                {loc('netSaved')}
              </div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: '#3ecf8e' }}>
                {netSaved >= 100 ? fmtInt(Math.round(netSaved)) : netSaved.toFixed(2)}
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 3 }}>€</span>
              </div>
              <div style={{ fontSize: 10, color: 'var(--muted-2)', marginTop: 6, fontFamily: "'JetBrains Mono',monospace" }}>
                vs {fmtInt(Math.round(gasCost))} € gas
              </div>
            </div>

            {/* Petrol Displaced */}
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px' }}>
              <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                {loc('petrolDisplaced')}
              </div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: '#5f7fd6' }}>
                {petrolL >= 100 ? fmtInt(Math.round(petrolL)) : petrolL.toFixed(1)}
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 3 }}>L</span>
              </div>
              <div style={{ fontSize: 10, color: 'var(--muted-2)', marginTop: 6, fontFamily: "'JetBrains Mono',monospace" }}>
                at {baselineL} L/100km
              </div>
            </div>

            {/* Emissions Avoided */}
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px' }}>
              <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                {loc('emissionsAvoided')}
              </div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: '#3ecf8e' }}>
                {co2Val}
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 3 }}>{co2Unit}</span>
              </div>
              <div style={{ fontSize: 10, color: 'var(--muted-2)', marginTop: 6, fontFamily: "'JetBrains Mono',monospace" }}>
                2.31 kg CO₂/L
              </div>
            </div>

            {/* Electricity Cost Paid */}
            <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px' }}>
              <div style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                {loc('cost')}
              </div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: 'var(--text-strong)' }}>
                {costEur.toFixed(2)}
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 3 }}>€</span>
              </div>
              <div style={{ fontSize: 10, color: 'var(--muted-2)', marginTop: 6, fontFamily: "'JetBrains Mono',monospace" }}>
                {s?.sessions ?? 0} {loc('sessions') ?? 'sessions'}
              </div>
            </div>
          </div>

          {/* Amortization Progress towards Net Purchase Price */}
          <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
              <span style={{ fontSize: 10.5, fontWeight: 600, textTransform: 'uppercase', color: 'var(--muted)' }}>
                {loc('amortization')}
              </span>
              <span style={{ fontSize: 11, fontFamily: "'JetBrains Mono',monospace", fontWeight: 700, color: '#3ecf8e' }}>
                {recoupedPct.toFixed(1)}% {loc('recouped')}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted-2)', fontFamily: "'JetBrains Mono',monospace", marginBottom: 8 }}>
              {fmtInt(Math.round(totalSaved))} € saved / {fmtInt(Math.round(vehicleNetPrice))} € net car
            </div>
            {/* Progress bar */}
            <div style={{ width: '100%', height: 7, background: 'var(--chip)', borderRadius: 4, overflow: 'hidden', border: '1px solid var(--border)' }}>
              <div
                style={{
                  width: `${Math.min(100, Math.max(0, recoupedPct))}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #5f7fd6 0%, #3ecf8e 100%)',
                  borderRadius: 4,
                  transition: 'width 0.4s ease',
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5, fontSize: 9.5, color: 'var(--muted-3)', fontFamily: "'JetBrains Mono',monospace" }}>
              <span>0%</span>
              <span>5%</span>
              <span>10%</span>
              <span>25%</span>
              <span>50%</span>
              <span>100%</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
