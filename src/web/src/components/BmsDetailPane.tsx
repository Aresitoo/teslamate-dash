import { useEffect, useRef, useState } from 'react'
import { BmsCalibrationResponse, BmsConfig, BmsScheduleState } from '../api'

export function SolcastWeatherIcon({ kwh, condition, size = 20 }: { kwh: number; condition?: string; size?: number }) {
  const c = (condition || '').toLowerCase()
  const kind =
    c.includes('lightning') || c.includes('storm')
      ? 'storm'
      : c.includes('rain') || c.includes('pouring') || c.includes('drizzle')
        ? 'rain'
        : c.includes('partly')
          ? 'partly'
          : c.includes('cloud') || c.includes('fog') || c.includes('overcast')
            ? 'cloudy'
            : c.includes('sun') || c.includes('clear')
              ? 'sunny'
              : kwh >= 15
                ? 'sunny'
                : kwh >= 10
                  ? 'partly'
                  : 'cloudy'

  return (
    <>
      <style>{`
        @keyframes solSunRotate { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes solSunPulse { 0%, 100% { transform: scale(1); filter: drop-shadow(0 0 2px rgba(255, 200, 61, 0.45)); } 50% { transform: scale(1.08); filter: drop-shadow(0 0 6px rgba(255, 200, 61, 0.85)); } }
        @keyframes solCloudDrift { 0%, 100% { transform: translateX(0); } 50% { transform: translateX(1.6px); } }
        @keyframes solCloudFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.2px); } }
        @keyframes solRainDrip { 0% { transform: translateY(-2px); opacity: 0.15; } 30% { opacity: 1; } 100% { transform: translateY(3px); opacity: 0.15; } }
        @keyframes solLightningBolt { 0%, 88%, 100% { opacity: 0.2; } 90% { opacity: 1; filter: drop-shadow(0 0 6px #ffd24a); } 94% { opacity: 1; } }
        .sol-sun-rays { transform-origin: 12px 12px; animation: solSunRotate 24s linear infinite; }
        .sol-sun-core { transform-origin: 12px 12px; animation: solSunPulse 3.5s ease-in-out infinite; }
        .sol-cloud-drift { animation: solCloudDrift 4.5s ease-in-out infinite; }
        .sol-cloud-float { animation: solCloudFloat 3.8s ease-in-out infinite; }
        .sol-rain-d1 { animation: solRainDrip 0.85s linear infinite; }
        .sol-rain-d2 { animation: solRainDrip 0.85s linear infinite 0.28s; }
        .sol-lightning-bolt { animation: solLightningBolt 4s ease-in-out infinite; }
      `}</style>
      {kind === 'sunny' && (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <g className="sol-sun-rays">
            <path d="M12 2.2v2.2M12 19.6v2.2M5.07 5.07l1.56 1.56M17.37 17.37l1.56 1.56M2.2 12h2.2M19.6 12h2.2M5.07 18.93l1.56-1.56M17.37 6.63l1.56-1.56" stroke="#ffc83d" strokeWidth="1.9" strokeLinecap="round" />
          </g>
          <circle className="sol-sun-core" cx="12" cy="12" r="4.6" fill="#ffc83d" />
        </svg>
      )}
      {kind === 'partly' && (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <g className="sol-sun-rays" style={{ transformOrigin: '9px 9px' }}>
            <path d="M9 2.5v1.6M9 13.9v1.6M4.4 4.4l1.1 1.1M12.5 12.5l1.1 1.1M2.5 9h1.6M13.9 9h1.6M4.4 13.6l1.1-1.1M12.5 5.5l1.1-1.1" stroke="#ffc83d" strokeWidth="1.5" strokeLinecap="round" />
          </g>
          <circle cx="9" cy="9" r="3.4" fill="#ffc83d" />
          <path className="sol-cloud-drift" d="M8.5 18.8h8.6a3.2 3.2 0 0 0 .4-6.38A4.4 4.4 0 0 0 8.8 11.4a3.7 3.7 0 0 0-.3 7.4z" fill="#e2e8f0" />
        </svg>
      )}
      {kind === 'cloudy' && (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path className="sol-cloud-float" d="M6.8 18.2h10.2a3.6 3.6 0 0 0 .5-7.16A5 5 0 0 0 7.9 9.5a4.2 4.2 0 0 0-1.1 8.7z" fill="#cbd5e1" />
        </svg>
      )}
      {kind === 'rain' && (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path className="sol-cloud-float" d="M6.8 15.2h10.2a3.4 3.4 0 0 0 .4-6.77A4.8 4.8 0 0 0 7.9 7a4 4 0 0 0-1.1 8.2z" fill="#94a3b8" />
          <line className="sol-rain-d1" x1="9" y1="16.5" x2="8.2" y2="20" stroke="#60a5fa" strokeWidth="1.7" strokeLinecap="round" />
          <line className="sol-rain-d2" x1="14" y1="16.5" x2="13.2" y2="20" stroke="#60a5fa" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      )}
      {kind === 'storm' && (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path className="sol-cloud-float" d="M6.8 14.8h10.2a3.4 3.4 0 0 0 .4-6.77A4.8 4.8 0 0 0 7.9 6.6a4 4 0 0 0-1.1 8.2z" fill="#64748b" />
          <path className="sol-lightning-bolt" d="M12.5 14.5l-2 3.8h2.2l-1 3.2 3.3-4.3h-2.1l1-2.7z" fill="#ffd24a" />
        </svg>
      )}
    </>
  )
}

export function CustomDateTimeSelect({
  value,
  onChange,
  daysAhead = 14,
  placeholder = 'Auto (best window)',
}: {
  value: string
  onChange: (nextLocalISO: string) => void
  daysAhead?: number
  placeholder?: string
}) {
  const [openMenu, setOpenMenu] = useState<'day' | 'time' | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!openMenu) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpenMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  const pad = (n: number) => String(n).padStart(2, '0')
  const now = new Date()
  const dayOptions: { value: string; shortLabel: string; wk: string; dayNum: number; isToday: boolean }[] = []
  for (let i = 0; i < daysAhead; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
    const val = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    const wk = d.toLocaleDateString([], { weekday: 'short' })
    const shortLabel =
      i === 0
        ? `Today (${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })})`
        : i === 1
          ? `Tomorrow (${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })})`
          : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
    dayOptions.push({ value: val, shortLabel, wk, dayNum: d.getDate(), isToday: i === 0 })
  }

  const timeOptions: string[] = []
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 30]) {
      timeOptions.push(`${pad(h)}:${pad(m)}`)
    }
  }

  const [curDate, curTime] = value && value.includes('T') ? value.split('T') : ['', '12:30']
  const selTime = curTime ? curTime.slice(0, 5) : '12:30'
  const activeDayLabel = curDate ? dayOptions.find((o) => o.value === curDate)?.shortLabel || curDate : placeholder

  const triggerStyle: React.CSSProperties = {
    padding: '6px 9px',
    fontSize: 11.5,
    fontWeight: 500,
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--card-2)',
    color: 'var(--text-strong)',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  }

  const popoverStyle: React.CSSProperties = {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    zIndex: 60,
    background: 'var(--panel)',
    border: '1px solid var(--border-chip)',
    borderRadius: 12,
    boxShadow: '0 18px 44px rgba(0,0,0,0.65)',
    padding: 10,
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'flex', gap: 6, flex: 1, minWidth: 0 }}>
      <button
        type="button"
        onClick={() => setOpenMenu(openMenu === 'day' ? null : 'day')}
        style={{ ...triggerStyle, flex: 1, minWidth: 0, borderColor: openMenu === 'day' ? 'var(--border-type-active)' : 'var(--border)' }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeDayLabel}</span>
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ opacity: 0.65, flexShrink: 0 }}>
          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <button
        type="button"
        disabled={!curDate}
        onClick={() => setOpenMenu(openMenu === 'time' ? null : 'time')}
        style={{ ...triggerStyle, width: 78, opacity: curDate ? 1 : 0.45, cursor: curDate ? 'pointer' : 'not-allowed', borderColor: openMenu === 'time' ? 'var(--border-type-active)' : 'var(--border)' }}
      >
        <span>{selTime}</span>
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ opacity: 0.65, flexShrink: 0 }}>
          <circle cx="8" cy="8" r="6" />
          <path d="M8 4.5v3.5l2.2 1.4" strokeLinecap="round" />
        </svg>
      </button>

      {openMenu === 'day' && (
        <div style={{ ...popoverStyle, left: 0, width: 292 }}>
          <button
            type="button"
            onClick={() => {
              onChange('')
              setOpenMenu(null)
            }}
            style={{
              width: '100%',
              padding: '6px 8px',
              marginBottom: 8,
              fontSize: 11,
              fontWeight: !curDate ? 700 : 500,
              borderRadius: 7,
              border: !curDate ? '1px solid #10b98166' : '1px solid var(--border)',
              background: !curDate ? '#10b98122' : 'var(--card-2)',
              color: !curDate ? '#34d399' : 'var(--text-strong)',
              cursor: 'pointer',
            }}
          >
            {placeholder}
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
            {dayOptions.map((o) => {
              const active = curDate === o.value
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => {
                    onChange(`${o.value}T${selTime}`)
                    setOpenMenu(null)
                  }}
                  style={{
                    padding: '6px 2px',
                    borderRadius: 8,
                    border: active ? '1px solid #3b82f6' : o.isToday ? '1px solid #fbbf2455' : '1px solid var(--border)',
                    background: active ? '#3b82f633' : 'var(--card-2)',
                    color: active ? '#93c5fd' : 'var(--text-strong)',
                    cursor: 'pointer',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 8.5, color: active ? '#93c5fd' : o.isToday ? '#fbbf24' : 'var(--muted)', fontWeight: 700 }}>{o.wk.toUpperCase()}</div>
                  <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 1 }}>{o.dayNum}</div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {openMenu === 'time' && (
        <div style={{ ...popoverStyle, right: 0, width: 256, maxHeight: 240, overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {timeOptions.map((t) => {
              const active = selTime === t
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    if (curDate) onChange(`${curDate}T${t}`)
                    setOpenMenu(null)
                  }}
                  style={{
                    padding: '5px 4px',
                    fontSize: 11,
                    fontWeight: active ? 700 : 500,
                    borderRadius: 7,
                    border: active ? '1px solid #3b82f6' : '1px solid var(--border)',
                    background: active ? '#3b82f633' : 'var(--card-2)',
                    color: active ? '#93c5fd' : 'var(--text-strong)',
                    cursor: 'pointer',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {t}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function toLocalInput(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function BmsDetailPane({
  data,
  initialTab = 'forecast',
  busy,
  onClose,
  onSaveConfig,
  onDispatchSchedule,
}: {
  data: BmsCalibrationResponse
  initialTab?: 'forecast' | 'manual' | 'settings'
  busy: boolean
  sentrySim?: 'auto' | 'on' | 'off'
  drivingSim?: 'auto' | 'parked'
  onChangeSim?: (sentry: 'auto' | 'on' | 'off', driving: 'auto' | 'parked') => void
  onClose: () => void
  onSaveConfig: (cfg: BmsConfig) => Promise<void>
  onDispatchSchedule: (
    action: 'accept' | 'manual' | 'pause' | 'resume' | 'cancel' | 'restore',
    manualTimes?: { solar: string; boost: string; end: string }
  ) => Promise<void>
}) {
  const [tab, setTab] = useState<'forecast' | 'manual' | 'settings'>(initialTab)
  const [cfgDraft, setCfgDraft] = useState<BmsConfig>(data.config)
  const [manualSolar, setManualSolar] = useState(toLocalInput(data.proposal.solar_start_iso))
  const [manualBoost, setManualBoost] = useState(toLocalInput(data.proposal.boost_start_iso))
  const [manualEnd, setManualEnd] = useState(toLocalInput(data.proposal.target_end_iso))

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    setCfgDraft(data.config)
    setManualSolar(toLocalInput(data.proposal.solar_start_iso))
    setManualBoost(toLocalInput(data.proposal.boost_start_iso))
    setManualEnd(toLocalInput(data.proposal.target_end_iso))
  }, [data])

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '7px 9px',
    fontSize: 12,
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--card-2)',
    color: 'var(--text-strong)',
    boxSizing: 'border-box',
    marginTop: 4,
  }

  const maxSol = Math.max(18, ...data.days.map((d) => d.solcast_kwh))
  const activeSched: BmsScheduleState = data.schedule
  const isSchedActive = activeSched.status === 'scheduled' || activeSched.status === 'paused'

  return (
    <div
      className="panel-anim"
      style={{
        position: 'absolute',
        top: 14,
        left: 14,
        bottom: 14,
        width: 436,
        zIndex: 6,
        background: 'var(--panel)',
        border: '1px solid var(--border-chip)',
        borderRadius: 18,
        boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px 12px', borderBottom: '1px solid var(--border)' }}>
        <button
          onClick={onClose}
          title="Close"
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            border: '1px solid var(--border)',
            background: 'var(--card)',
            color: 'var(--text-strong)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16">
            <path d="M9.5 3.5 L5 8 L9.5 12.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 6, color: '#34d399', background: '#10b98122' }}>
              BMS PLANNER
            </span>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>
              {data.pack_capacity_kwh} kWh · {data.avg_wh_per_km} Wh/km
            </span>
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-strong)', marginTop: 3 }}>
            Solar, Tariff &amp; V2C Control
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div style={{ display: 'flex', gap: 4, padding: '10px 16px 0' }}>
        {(['forecast', 'manual', 'settings'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              flex: 1,
              padding: '7px 10px',
              fontSize: 11.5,
              fontWeight: tab === t ? 700 : 500,
              borderRadius: 8,
              border: tab === t ? '1px solid var(--border-type-active)' : '1px solid var(--border)',
              background: tab === t ? 'var(--type-active)' : 'var(--card)',
              color: tab === t ? 'var(--type-active-text)' : 'var(--muted-2)',
              cursor: 'pointer',
              textTransform: 'capitalize',
            }}
          >
            {t === 'forecast' ? 'Forecast & Cost' : t === 'manual' ? 'Manual Schedule' : 'Settings'}
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {tab === 'forecast' && (() => {
          const W = 388
          const H = 178
          const topPad = 24
          const botPad = 26
          const chartH = H - topPad - botPad
          const colW = W / Math.max(1, data.days.length)
          const yOfSoc = (pct: number) => topPad + (1 - Math.min(100, Math.max(0, pct)) / 100) * chartH
          const coastPts = data.days
            .map((d, i) => `${(colW * i + colW / 2).toFixed(1)},${yOfSoc(d.projected_end_soc).toFixed(1)}`)
            .join(' ')
          const planPts = data.days
            .map((d, i) => `${(colW * i + colW / 2).toFixed(1)},${yOfSoc(d.planned_end_soc ?? d.projected_end_soc).toFixed(1)}`)
            .join(' ')
          const deepY = yOfSoc(data.config.deep_soc_target)

          return (
            <>
              {/* SVG Graph: Planned SoC vs No-Charge Coasting + Solcast PV Bars */}
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--card)', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>7-Day Battery &amp; Solar Plan</span>
                  <span style={{ fontSize: 9.5, color: 'var(--muted)' }}>
                    <span style={{ color: '#34d399' }}>● Plan</span> · <span style={{ color: '#94a3b8' }}>┄ Coast</span> · <span style={{ color: '#fbbf24' }}>▮ Solar</span> · <span style={{ color: '#fca5a5' }}>┄ {data.config.deep_soc_target}%</span>
                  </span>
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--muted-2)', marginBottom: 10, lineHeight: 1.4 }}>
                  {data.coast_summary || `Green shows your battery draining to ${data.config.deep_soc_target}% and charging to 100%.`}
                </div>

                <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible' }}>
                  <defs>
                    <linearGradient id="solAmberBar" x1="0" y1="1" x2="0" y2="0">
                      <stop offset="0%" stopColor="#b45309" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.85" />
                    </linearGradient>
                  </defs>
                  <line x1={0} y1={deepY} x2={W} y2={deepY} stroke="#f87171" strokeDasharray="3 3" strokeOpacity={0.55} />

                  {data.days.map((d, i) => {
                    const barH = (d.solcast_kwh / maxSol) * (chartH * 0.72)
                    const x = colW * i + colW * 0.30
                    const bw = colW * 0.40
                    const y = H - botPad - barH
                    const dt = new Date(`${d.date}T12:00:00`)
                    const shortDate = `${dt.getDate()}/${dt.getMonth() + 1}`
                    return (
                      <g key={d.date}>
                        {d.recommended && (
                          <rect x={colW * i + 2} y={2} width={colW - 4} height={H - 2} rx={8} fill="#10b98114" stroke="#10b98155" />
                        )}
                        <rect x={x} y={y} width={bw} height={Math.max(3, barH)} rx={4} fill="url(#solAmberBar)" />
                        <text x={colW * i + colW / 2} y={H - 14} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={d.recommended ? '#34d399' : '#cbd5e1'}>
                          {i === 0 ? 'TODAY' : d.day_name.toUpperCase()}
                        </text>
                        <text x={colW * i + colW / 2} y={H - 4} textAnchor="middle" fontSize={8.5} fill="#64748b">
                          {shortDate} · {d.solcast_kwh.toFixed(0)}kWh
                        </text>
                      </g>
                    )
                  })}

                  <polyline fill="none" stroke="#94a3b8" strokeWidth={1.6} strokeDasharray="4 4" points={coastPts} />
                  <polyline fill="none" stroke="#34d399" strokeWidth={2.5} points={planPts} />

                  {data.days.map((d, i) => {
                    const x = colW * i + colW / 2
                    const planVal = d.planned_end_soc ?? d.projected_end_soc
                    const py = yOfSoc(planVal)
                    return (
                      <g key={`pt-${d.date}`}>
                        <circle cx={x} cy={py} r={3.8} fill={planVal >= 99 ? '#34d399' : planVal <= data.config.deep_soc_target ? '#f87171' : '#60a5fa'} stroke="#0f172a" strokeWidth={1.2} />
                        <text x={x} y={py - 7} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={planVal >= 99 ? '#34d399' : '#f1f5f9'}>
                          {Math.round(planVal)}%
                        </text>
                      </g>
                    )
                  })}

                  {/* Clean red dashed target line (label lives in legend above) */}
                </svg>
              </div>

            {/* Tariff & V2C Telemetry */}
            <div style={{ padding: 14, borderRadius: 14, background: 'var(--card)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-strong)', marginBottom: 8 }}>Live Grid, Tariff &amp; V2C</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 11.5 }}>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>P1 PEAK</div>
                  <div style={{ fontWeight: 700, color: '#f87171' }}>{data.tariff.p1_peak.toFixed(3)} €/kWh</div>
                </div>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>P2 FLAT</div>
                  <div style={{ fontWeight: 700, color: '#fbbf24' }}>{data.tariff.p2_flat.toFixed(3)} €/kWh</div>
                </div>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>P3 VALLEY</div>
                  <div style={{ fontWeight: 700, color: '#34d399' }}>{data.tariff.p3_valley.toFixed(3)} €/kWh</div>
                </div>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>V2C PROFILE</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-strong)' }}>{data.v2c.profile}</div>
                </div>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>CAR LIMIT</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-strong)' }}>{data.v2c.car_charge_limit}%</div>
                </div>
                <div style={{ background: 'var(--card-2)', padding: 8, borderRadius: 8 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>WALL NEEDED</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-strong)' }}>{data.proposal.wall_kwh_needed} kWh</div>
                </div>
              </div>
              <div style={{ marginTop: 10, fontSize: 11, color: 'var(--muted-2)', lineHeight: 1.45 }}>
                Home Assistant uses local <strong>TeslaBLE</strong> to raise your car limit to 100% when charging starts, then restores <strong>50%</strong> and <code>FV + Min</code> (<code>29 A</code>) when done, unplugged, or cancelled.
              </div>
              <button
                disabled={busy}
                onClick={() => onDispatchSchedule('restore')}
                style={{ marginTop: 10, width: '100%', padding: '7px 10px', fontSize: 11, fontWeight: 600, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--chip)', color: 'var(--text-strong)', cursor: 'pointer' }}
              >
                Restore Baseline Now (FV + Min · 29 A · 50% Limit)
              </button>
            </div>
          </>
          )
        })()}

        {tab === 'manual' && (
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>Custom V2C Schedule</div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>1. Start FV + Min (Solar + {data.config.fv_min_base_watts}W base)</div>
              <CustomDateTimeSelect value={manualSolar} onChange={setManualSolar} placeholder="Pick solar start day" />
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>2. Switch to Boost (Red + Fotovoltaica overnight)</div>
              <CustomDateTimeSelect value={manualBoost} onChange={setManualBoost} placeholder="Pick Boost start day" />
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>3. Target End (Restore FV + Min &amp; 50% limit)</div>
              <CustomDateTimeSelect value={manualEnd} onChange={setManualEnd} placeholder="Pick target end day" />
            </div>
            {!isSchedActive ? (
              <button
                disabled={busy}
                onClick={() => onDispatchSchedule('manual', { solar: manualSolar, boost: manualBoost, end: manualEnd })}
                style={{ padding: '9px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: 'none', background: '#3b82f6', color: '#fff', cursor: 'pointer' }}
              >
                {busy ? 'Dispatching...' : 'Dispatch Manual Schedule to HA'}
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  disabled={busy}
                  onClick={() => onDispatchSchedule(activeSched.paused ? 'resume' : 'pause')}
                  style={{ flex: 1, padding: '9px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: 'none', background: activeSched.paused ? '#3b82f6' : '#f59e0b', color: '#fff', cursor: 'pointer' }}
                >
                  {activeSched.paused ? 'Resume Charging' : 'Pause Now'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => onDispatchSchedule('cancel')}
                  style={{ padding: '9px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: '1px solid #ef444466', background: '#ef444422', color: '#f87171', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && (
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>Calibration &amp; Grid Parameters</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10, fontSize: 11 }}>
              <label style={{ color: 'var(--muted)' }}>
                ICP Limit (kW)
                <input type="number" step="0.1" value={cfgDraft.icp_limit_kw} onChange={(e) => setCfgDraft({ ...cfgDraft, icp_limit_kw: parseFloat(e.target.value) || 4.2 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                House Base (W)
                <input type="number" step="50" value={cfgDraft.house_base_watts} onChange={(e) => setCfgDraft({ ...cfgDraft, house_base_watts: parseFloat(e.target.value) || 0 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                FV+Min Base (W)
                <input type="number" step="50" value={cfgDraft.fv_min_base_watts} onChange={(e) => setCfgDraft({ ...cfgDraft, fv_min_base_watts: parseFloat(e.target.value) || 1250 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                Cadence (days)
                <input type="number" step="1" value={cfgDraft.cadence_days} onChange={(e) => setCfgDraft({ ...cfgDraft, cadence_days: parseInt(e.target.value, 10) || 30 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                Deep Target (%)
                <input type="number" step="1" value={cfgDraft.deep_soc_target} onChange={(e) => setCfgDraft({ ...cfgDraft, deep_soc_target: parseInt(e.target.value, 10) || 20 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                Max 100% Idle (h)
                <input type="number" step="0.5" value={cfgDraft.max_idle_hours_at_100} onChange={(e) => setCfgDraft({ ...cfgDraft, max_idle_hours_at_100: parseFloat(e.target.value) || 2 })} style={inputStyle} />
              </label>
              <label style={{ color: 'var(--muted)' }}>
                AC Efficiency (%)
                <input type="number" step="0.5" value={cfgDraft.ac_efficiency_pct} onChange={(e) => setCfgDraft({ ...cfgDraft, ac_efficiency_pct: parseFloat(e.target.value) || 88 })} style={inputStyle} />
              </label>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--muted-2)', marginTop: 4 }}>
              <input type="checkbox" checked={cfgDraft.use_custom_prices} onChange={(e) => setCfgDraft({ ...cfgDraft, use_custom_prices: e.target.checked })} />
              Override HA tariff prices (€/kWh)
            </label>
            {cfgDraft.use_custom_prices && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 11 }}>
                <label style={{ color: 'var(--muted)' }}>
                  P1 Peak
                  <input type="number" step="0.001" value={cfgDraft.price_p1} onChange={(e) => setCfgDraft({ ...cfgDraft, price_p1: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                </label>
                <label style={{ color: 'var(--muted)' }}>
                  P2 Flat
                  <input type="number" step="0.001" value={cfgDraft.price_p2} onChange={(e) => setCfgDraft({ ...cfgDraft, price_p2: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                </label>
                <label style={{ color: 'var(--muted)' }}>
                  P3 Valley
                  <input type="number" step="0.001" value={cfgDraft.price_p3} onChange={(e) => setCfgDraft({ ...cfgDraft, price_p3: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                </label>
              </div>
            )}
            <button
              disabled={busy}
              onClick={() => onSaveConfig(cfgDraft)}
              style={{ marginTop: 4, padding: '9px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: 'none', background: '#3b82f6', color: '#fff', cursor: 'pointer' }}
            >
              {busy ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
