import { BmsCalibrationResponse } from '../api'
import { CustomDateTimeSelect, SolcastWeatherIcon } from './BmsDetailPane'

function fmtShortDT(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function ScheduleTimelineStrip({ schedule, marginBottom = 0 }: { schedule: BmsCalibrationResponse['schedule']; marginBottom?: number }) {
  const hasBoost =
    Boolean(schedule.boost_start_iso) &&
    Boolean(schedule.target_end_iso) &&
    Math.abs(new Date(schedule.boost_start_iso).getTime() - new Date(schedule.target_end_iso).getTime()) >= 60000
  const rowStyle = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } as const
  const valStyle = { color: 'var(--text-strong)', fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10.5, color: 'var(--muted-2)', background: 'var(--card-2)', padding: '7px 10px', borderRadius: 8, marginBottom }}>
      <div style={rowStyle}>
        <span>{hasBoost ? 'FV + Min' : 'FV + Min (no Boost)'}</span>
        <span style={valStyle}>{fmtShortDT(schedule.solar_start_iso)}</span>
      </div>
      {hasBoost && (
        <div style={rowStyle}>
          <span>Boost</span>
          <span style={valStyle}>{fmtShortDT(schedule.boost_start_iso)}</span>
        </div>
      )}
      <div style={rowStyle}>
        <span>{hasBoost ? 'End' : 'Deadline'}</span>
        <span style={valStyle}>{fmtShortDT(schedule.target_end_iso)}</span>
      </div>
    </div>
  )
}

export function BmsCalibrationPanel({
  data,
  loading,
  err,
  tripInput,
  targetSoc,
  drivingSim,
  onDrivingSimChange,
  busy,
  toast,
  onTripInputChange,
  onTargetSocChange,
  onRecalc,
  onOpenPane,
  onDispatchSchedule,
}: {
  data: BmsCalibrationResponse | null
  loading: boolean
  err: string | null
  tripInput: string
  targetSoc: number
  drivingSim: 'auto' | 'parked'
  onDrivingSimChange: (d: 'auto' | 'parked') => void
  busy: boolean
  toast: string | null
  onTripInputChange: (val: string) => void
  onTargetSocChange: (soc: number) => void
  onRecalc: (trip: string) => void
  onOpenPane: (tab: 'session' | 'forecast' | 'manual' | 'settings') => void
  onDispatchSchedule: (action: 'accept' | 'manual' | 'pause' | 'resume' | 'cancel' | 'restore') => void
}) {
  if (loading && !data) {
    return (
      <div style={{ padding: 16, borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)', fontSize: 12, color: 'var(--muted)' }}>
        Loading BMS Calibration Coach...
      </div>
    )
  }

  if (err && !data) {
    return (
      <div style={{ padding: 16, borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)', fontSize: 12, color: '#f87171' }}>
        {err}
      </div>
    )
  }

  if (!data) return null

  const badgeColor =
    data.status === 'due'
      ? '#f87171'
      : data.status === 'due_soon' || data.status === 'due_routine'
        ? '#fbbf24'
        : '#34d399'
  const badgeLabel =
    data.status === 'due'
      ? 'Due'
      : data.status === 'due_routine'
        ? '100% Due'
        : data.status === 'due_soon'
          ? 'Due Soon'
          : 'Calibrated'

  const activeSched = data.schedule.status === 'scheduled' || data.schedule.status === 'paused'
  const pastSolarStart =
    Boolean(data.schedule.solar_start_iso) &&
    !Number.isNaN(new Date(data.schedule.solar_start_iso).getTime()) &&
    Date.now() >= new Date(data.schedule.solar_start_iso).getTime()
  const isScheduledFuture = activeSched && !pastSolarStart
  const isRunningSession = activeSched
  const isAutoPaused = pastSolarStart && Boolean(data.v2c?.paused) && !data.schedule.paused
  const isPausedAny = Boolean(data.schedule.paused) || (pastSolarStart && Boolean(data.v2c?.paused))
  const isActuallyCharging = activeSched && pastSolarStart && !isPausedAny
  const dotColor = isActuallyCharging ? '#34d399' : isPausedAny ? '#fbbf24' : '#60a5fa'
  const cardBorder = isActuallyCharging ? '1px solid #10b98155' : isPausedAny ? '1px solid #f59e0b55' : '1px solid #3b82f655'
  const statusTitle = isScheduledFuture
    ? ((data.schedule.target_soc || 100) < 100 ? 'Charge Scheduled' : 'Calibration Scheduled')
    : isAutoPaused
      ? 'Charge Paused (Solar)'
      : data.schedule.paused
        ? 'Charge Paused'
        : (data.schedule.target_soc || 100) < 100
          ? 'Charge Running'
          : 'Calibration Running'
  const isCalibratedIdle = (data.status === 'calibrated' || data.status === 'optimal') && !tripInput && !activeSched && targetSoc >= 100
  const maxSol = Math.max(18, ...data.days.map((d) => d.solcast_kwh))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {/* Top Status Card */}
      <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)' }}>BMS Calibration</span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 99,
                background: `${badgeColor}22`,
                color: badgeColor,
                border: `1px solid ${badgeColor}55`,
              }}
            >
              {badgeLabel}
            </span>
          </div>
          <button
            onClick={() => onOpenPane('forecast')}
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: 7,
              border: '1px solid var(--border)',
              background: 'var(--chip)',
              color: 'var(--text-strong)',
              cursor: 'pointer',
            }}
          >
            Planner &amp; Settings →
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <div style={{ background: 'var(--card-2)', padding: '7px 9px', borderRadius: 8 }}>
            <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>DEEP &le;{data.config.deep_soc_target}%</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)', marginTop: 2 }}>
              {data.days_since_deep != null ? `${data.days_since_deep}d ago` : 'Never'}
            </div>
          </div>
          <div style={{ background: 'var(--card-2)', padding: '7px 9px', borderRadius: 8 }}>
            <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>LAST 100%</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)', marginTop: 2 }}>
              {data.days_since_100 != null ? `${data.days_since_100}d ago` : 'Never'}
            </div>
          </div>
          <div style={{ background: 'var(--card-2)', padding: '7px 9px', borderRadius: 8 }}>
            <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>NOW / ICP</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-strong)', marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
              {data.current_soc}% · {data.effective_grid_kw} kW
            </div>
          </div>
        </div>
        <div style={{ marginTop: 8, fontSize: 10, color: 'var(--muted-2)', display: 'flex', justifyContent: 'space-between' }}>
          <span>Car: <strong style={{ color: data.car_state === 'driving' ? '#60a5fa' : 'var(--text-strong)', textTransform: 'capitalize' }}>{data.car_state || 'online'}</strong> · Today: {data.today_driven_km ?? 0} km</span>
          <span>Sentry: <strong style={{ color: data.v2c?.sentry_mode ? '#fbbf24' : '#34d399' }}>{data.v2c?.sentry_mode ? 'ON' : 'OFF'}</strong></span>
        </div>
      </div>

      {/* Charge Target & Ready By Bar (Auto-calculates on change) */}
      <div style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--muted)' }}>CHARGE TARGET &amp; READY BY</span>
          {(tripInput || targetSoc < 100) && (
            <button
              onClick={() => {
                onTripInputChange('')
                onTargetSocChange(100)
                onRecalc('')
              }}
              style={{ fontSize: 10, color: '#60a5fa', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
            >
              Reset to Auto
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4 }}>
          {[50, 60, 70, 80, 90, 100].map((pct) => {
            const active = targetSoc === pct
            return (
              <button
                key={pct}
                type="button"
                onClick={() => onTargetSocChange(pct)}
                style={{
                  padding: '5px 0',
                  fontSize: 11,
                  fontWeight: active ? 700 : 500,
                  borderRadius: 7,
                  border: active ? '1px solid #10b98188' : '1px solid var(--border)',
                  background: active ? '#10b98122' : 'var(--card-2)',
                  color: active ? '#34d399' : 'var(--muted-2)',
                  cursor: 'pointer',
                }}
              >
                {pct}%
              </button>
            )
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {(['auto', 'parked'] as const).map((mode) => {
            const active = drivingSim === mode
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onDrivingSimChange(mode)}
                style={{
                  padding: '4px 6px',
                  fontSize: 10.5,
                  fontWeight: active ? 700 : 500,
                  borderRadius: 7,
                  border: active ? '1px solid #3b82f688' : '1px solid var(--border)',
                  background: active ? '#3b82f622' : 'var(--card-2)',
                  color: active ? '#93c5fd' : 'var(--muted-2)',
                  cursor: 'pointer',
                }}
              >
                {mode === 'auto' ? 'Normal (driving)' : 'Parked (no rush)'}
              </button>
            )
          })}
        </div>
        <CustomDateTimeSelect
          value={tripInput}
          onChange={(val) => {
            onTripInputChange(val)
            onRecalc(val)
          }}
        />
      </div>

      {/* Main Coach Card: Live Progress / Calibrated Countdown / Proposal */}
      {isRunningSession ? (
        <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--card)', border: cardBorder }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span
                className={isActuallyCharging ? 'bms-dot-pulse' : undefined}
                style={{ width: 8, height: 8, borderRadius: 99, background: dotColor, boxShadow: `0 0 8px ${dotColor}` }}
              />
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-strong)' }}>
                {statusTitle}
              </span>
            </div>
            <button
              onClick={() => onOpenPane('session')}
              style={{ fontSize: 10.5, fontWeight: 700, color: '#34d399', background: '#10b98118', border: '1px solid #10b98144', borderRadius: 7, padding: '3px 8px', cursor: 'pointer' }}
            >
              Live Pane →
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7, marginBottom: 10 }}>
            <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
              <div style={{ fontSize: 9, color: 'var(--muted)' }}>PROGRESS</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', marginTop: 1, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{data.current_soc}% → {data.schedule.target_soc || data.proposal.target_soc || 100}%</div>
            </div>
            <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
              <div style={{ fontSize: 9, color: 'var(--muted)' }}>ACTIVE PHASE</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)', marginTop: 1 }}>{data.v2c.profile}</div>
            </div>
            <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
              <div style={{ fontSize: 9, color: 'var(--muted)' }}>TARGET END</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-strong)', marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtShortDT(data.schedule.target_end_iso)}</div>
            </div>
          </div>
          <ScheduleTimelineStrip schedule={data.schedule} marginBottom={10} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              disabled={busy}
              onClick={() => onDispatchSchedule(isPausedAny ? 'resume' : 'pause')}
              style={{ flex: 1, padding: '8px 10px', fontSize: 11.5, fontWeight: 700, borderRadius: 8, border: 'none', background: isPausedAny ? '#3b82f6' : '#f59e0b', color: '#fff', cursor: 'pointer' }}
            >
              {isPausedAny ? 'Resume' : 'Pause Now'}
            </button>
            <button
              disabled={busy}
              onClick={() => onDispatchSchedule('cancel')}
              style={{ padding: '8px 12px', fontSize: 11.5, fontWeight: 600, borderRadius: 8, border: '1px solid #ef444466', background: '#ef444422', color: '#f87171', cursor: 'pointer' }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : isCalibratedIdle ? (
        <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--card)', border: '1px solid #10b98144' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#34d399' }}>Battery Calibrated</span>
            <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>V2C: {data.v2c.profile}</span>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted-2)', lineHeight: 1.5, marginBottom: 10 }}>
            Next 100% top-up in <strong style={{ color: 'var(--text-strong)' }}>{data.next_routine_in_days}d</strong> · Deep &le;{data.config.deep_soc_target}% calibration in{' '}
            <strong style={{ color: 'var(--text-strong)' }}>{data.next_deep_in_days}d</strong>. Pick a date above anytime if you need a trip plan.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => onOpenPane('session')}
              style={{ flex: 1, padding: '8px 10px', fontSize: 11.5, fontWeight: 700, borderRadius: 8, border: '1px solid #10b98155', background: '#10b98118', color: '#34d399', cursor: 'pointer' }}
            >
              View Last Debrief →
            </button>
            <button
              onClick={() => onOpenPane('settings')}
              style={{ padding: '8px 10px', fontSize: 11, fontWeight: 600, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--chip)', color: 'var(--text-strong)', cursor: 'pointer' }}
            >
              Settings
            </button>
            <button
              disabled={busy}
              onClick={() => onDispatchSchedule('restore')}
              title="Reset V2C to FV+Min / 29A and TeslaBLE limit to 50%"
              style={{ padding: '8px 10px', fontSize: 11, fontWeight: 600, borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-2)', cursor: 'pointer' }}
            >
              Restore
            </button>
          </div>
        </div>
      ) : (
      <div style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-strong)' }}>{data.proposal.title}</span>
          <span style={{ fontSize: 12, color: '#34d399', fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>~{data.proposal.est_cost_eur.toFixed(2)} €</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7, marginBottom: 10 }}>
          <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
            <div style={{ fontSize: 9, color: 'var(--muted)' }}>SOLAR EST</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#fbbf24', marginTop: 1, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{data.proposal.est_solar_kwh} kWh</div>
          </div>
          <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
            <div style={{ fontSize: 9, color: 'var(--muted)' }}>GRID EST</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)', marginTop: 1, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{data.proposal.est_grid_kwh} kWh</div>
          </div>
          <div style={{ background: 'var(--card-2)', padding: '6px 8px', borderRadius: 8 }}>
            <div style={{ fontSize: 9, color: 'var(--muted)' }}>WINDOW</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)', marginTop: 1, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{data.proposal.est_duration_hours}h</div>
          </div>
        </div>

        {(data.proposal.cold_buffer_pct ?? 0) > 0 && (
          <div style={{ fontSize: 10.5, color: '#7dd3fc', background: '#0ea5e915', border: '1px solid #0ea5e933', borderRadius: 7, padding: '4px 8px', marginBottom: 8 }}>
            Cold buffer (-{data.proposal.cold_buffer_pct}%{data.proposal.outside_temp_c != null ? ` at ${data.proposal.outside_temp_c.toFixed(1)}°C` : ''}) applied to winter ETA
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11.5, color: 'var(--muted-2)', lineHeight: 1.45, marginBottom: 11 }}>
          {data.proposal.advice_lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>

        {data.proposal.idle_warning && (
          <div style={{ fontSize: 10.5, color: '#fbbf24', background: '#fbbf2415', border: '1px solid #fbbf2444', borderRadius: 8, padding: '6px 9px', marginBottom: 10 }}>
            {data.proposal.idle_warning}
          </div>
        )}

        {/* V2C Live & Schedule Controls */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--muted)', marginBottom: 8 }}>
            <span>V2C: {data.v2c.profile} ({data.v2c.paused ? 'Paused' : data.v2c.charging ? 'Charging' : data.v2c.connected ? 'Connected' : 'Unplugged'})</span>
            <span>Schedule: {data.schedule.status === 'idle' ? 'Off' : data.schedule.status}</span>
          </div>

          {!activeSched ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                disabled={busy}
                onClick={() => onDispatchSchedule('accept')}
                style={{ flex: 1, padding: '8px 10px', fontSize: 11.5, fontWeight: 700, borderRadius: 8, border: 'none', background: '#10b981', color: '#052e16', cursor: 'pointer' }}
              >
                Accept Proposal
              </button>
              <button
                disabled={busy}
                onClick={() => onOpenPane('manual')}
                style={{ padding: '8px 10px', fontSize: 11.5, fontWeight: 600, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--chip)', color: 'var(--text-strong)', cursor: 'pointer' }}
              >
                Manual →
              </button>
              <button
                disabled={busy}
                onClick={() => onDispatchSchedule('restore')}
                title="Reset V2C to FV+Min / 29A and TeslaBLE limit to 50%"
                style={{ padding: '8px 10px', fontSize: 11, fontWeight: 600, borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-2)', cursor: 'pointer' }}
              >
                Restore
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <ScheduleTimelineStrip schedule={data.schedule} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  disabled={busy}
                  onClick={() => onDispatchSchedule(data.schedule.paused ? 'resume' : 'pause')}
                  style={{ flex: 1, padding: '8px 10px', fontSize: 11.5, fontWeight: 700, borderRadius: 8, border: 'none', background: data.schedule.paused ? '#3b82f6' : '#f59e0b', color: '#fff', cursor: 'pointer' }}
                >
                  {data.schedule.paused ? 'Resume' : 'Pause Now'}
                </button>
                <button
                  disabled={busy}
                  onClick={() => onDispatchSchedule('cancel')}
                  style={{ padding: '8px 12px', fontSize: 11.5, fontWeight: 600, borderRadius: 8, border: '1px solid #ef444466', background: '#ef444422', color: '#f87171', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* HA-inspired 7-Day Solcast + Planned SoC Strip */}
      <div style={{ padding: '12px 12px', borderRadius: 12, background: 'var(--card)', border: '1px solid var(--border)' }}>
        <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>7-DAY SOLCAST &amp; PLANNED SoC</span>
          <span style={{ color: '#34d399', fontWeight: 600 }}>P3: {data.tariff.p3_valley.toFixed(3)}€</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center' }}>
          {data.days.map((d, idx) => {
            const isToday = idx === 0
            const totalH = Math.max(10, Math.round((d.solcast_kwh / maxSol) * 52))
            const actualVal = isToday ? (d.actual_kwh ?? 0) : 0
            const actRatio = isToday && d.solcast_kwh > 0 ? Math.min(1, Math.max(0.08, actualVal / d.solcast_kwh)) : 0
            const actH = Math.round(totalH * actRatio)
            const remH = Math.max(0, totalH - actH)
            const planPct = Math.round(d.planned_end_soc ?? d.projected_end_soc)
            return (
              <button
                key={d.date}
                onClick={() => {
                  const next = `${d.date}T12:30`
                  onTripInputChange(next)
                  onRecalc(next)
                }}
                title={
                  isToday
                    ? `Today: ${actualVal.toFixed(1)} kWh generated / ${d.solcast_kwh.toFixed(1)} kWh est`
                    : `Target 100% on ${d.date} 12:30 (if no charge: ${Math.round(d.projected_end_soc)}%)`
                }
                style={{
                  padding: '8px 2px 7px',
                  borderRadius: 10,
                  background: d.recommended ? '#10b98118' : isToday ? 'rgba(255, 179, 0, 0.06)' : 'var(--card-2)',
                  border: d.recommended ? '1px solid #10b98177' : isToday ? '1px solid rgba(255, 179, 0, 0.32)' : '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  cursor: 'pointer',
                }}
              >
                <SolcastWeatherIcon kwh={d.solcast_kwh} condition={d.condition} size={20} />
                <div style={{ fontSize: 11, fontWeight: 800, color: isToday ? '#ffc83d' : '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                  {d.solcast_kwh.toFixed(1)}
                </div>
                <div style={{ height: 54, width: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                  {isToday ? (
                    <div
                      style={{
                        width: 13,
                        height: totalH,
                        borderRadius: 5,
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column-reverse',
                        background: 'rgba(255, 179, 0, 0.15)',
                        border: '1px solid rgba(255, 179, 0, 0.75)',
                        boxShadow: '0 0 10px rgba(255, 179, 0, 0.4)',
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: actH,
                          background: 'linear-gradient(180deg, #ffb74d 0%, #ff7043 100%)',
                        }}
                      />
                      {remH > 0 && (
                        <div
                          style={{
                            width: '100%',
                            height: remH,
                            background: 'repeating-linear-gradient(45deg, rgba(255, 183, 77, 0.35), rgba(255, 183, 77, 0.35) 2px, rgba(255, 183, 77, 0.1) 2px, rgba(255, 183, 77, 0.1) 4px)',
                            opacity: 0.85,
                          }}
                        />
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        width: 13,
                        height: totalH,
                        borderRadius: 5,
                        background: 'linear-gradient(180deg, rgba(255, 179, 0, 0.85) 0%, rgba(255, 112, 67, 0.55) 100%)',
                      }}
                    />
                  )}
                </div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: planPct >= 99 ? '#34d399' : planPct <= data.config.deep_soc_target ? '#f87171' : 'var(--text-strong)', fontVariantNumeric: 'tabular-nums' }}>{planPct}%</div>
                <div style={{ fontSize: 9, fontWeight: 800, color: d.recommended ? '#34d399' : isToday ? '#ffc83d' : 'var(--muted)' }}>
                  {isToday ? 'TODAY' : d.day_name.toUpperCase()}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {toast && (
        <div style={{ fontSize: 11, textAlign: 'center', color: '#34d399', padding: '6px 10px', background: '#10b98122', borderRadius: 8 }}>
          {toast}
        </div>
      )}
    </div>
  )
}
