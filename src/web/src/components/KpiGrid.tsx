import { BmsCalibrationPanel } from './BmsCalibrationPanel'
import type { BmsCalibrationResponse } from '../api'
import { useState, useRef } from 'react'
import type { Activity, EconomicsData, Summary, StandbyDrain, Window } from '../api'
import { api } from '../api'
import { useEffect } from 'react'
import { fmtInt, kmToUnit } from '../format'
import { loc } from '../localization'

type Props = {
  summary: Summary | null
  lifetimeSummary?: Summary | null
  economics?: EconomicsData | null
  units: 'km' | 'mi'
  label: string
  activities?: Activity[]
  onSelectActivity?: (id: string) => void
  onFilterUnpriced?: () => void
  initialView?: 'telemetry' | 'economics' | 'insights'
  initialInsightTab?: 'scatter' | 'sources' | 'coverage' | 'standby' | 'bms'
  carId?: number | null
  win?: Window
  onBmsActiveChange?: (active: boolean) => void
  bmsState?: {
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
  }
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

/* -------------------------------------------------------------------------
 * Component: Temperature vs. Efficiency Scatter Plot (Pure SVG)
 * ------------------------------------------------------------------------- */
function TempEfficiencyScatter({ activities, onSelectActivity }: { activities?: Activity[]; onSelectActivity?: (id: string) => void }) {
  const [hoveredDrive, setHoveredDrive] = useState<Activity | null>(null)
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragStartRef = useRef<{ x: number; minX: number; maxX: number } | null>(null)
  const hasDraggedRef = useRef(false)

  const drives = (activities || []).filter(
    (a) => a.kind === 'drive' && a.outsideTemp != null && a.effWhKm != null && (a.km || 0) >= 1.5 && a.effWhKm >= 70 && a.effWhKm <= 350
  )

  if (drives.length < 3) {
    return (
      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px', textAlign: 'center', color: 'var(--muted-2)', fontSize: 11 }}>
        {loc('notEnoughDrives') ?? 'Need at least 3 drives with temperature to plot efficiency curve.'}
      </div>
    )
  }

  const temps = drives.map((d) => d.outsideTemp!)
  const effs = drives.map((d) => d.effWhKm!)

  const minT = Math.floor(Math.min(...temps))
  const maxT = Math.ceil(Math.max(...temps))
  const fullMinX = Math.min(0, minT - 2)
  const fullMaxX = Math.max(35, maxT + 2)

  const curMinX = zoomRange ? zoomRange[0] : fullMinX
  const curMaxX = zoomRange ? zoomRange[1] : fullMaxX

  const minE = Math.floor(Math.min(...effs) / 20) * 20
  const maxE = Math.ceil(Math.max(...effs) / 20) * 20

  const n = drives.length
  const sx = temps.reduce((a, b) => a + b, 0)
  const sy = effs.reduce((a, b) => a + b, 0)
  const avgEff = Math.round(sy / (n || 1))
  const sxy = drives.reduce((sum, d) => sum + d.outsideTemp! * d.effWhKm!, 0)
  const sxx = temps.reduce((sum, t) => sum + t * t, 0)
  const denom = n * sxx - sx * sx
  const slope = denom !== 0 ? (n * sxy - sx * sy) / denom : 0
  const intercept = (sy - slope * sx) / (n || 1)
  const coldPenalty10C = Math.round(Math.abs(slope) * 10)

  // Chart dimensions
  const W = 360
  const H = 145
  const PL = 32
  const PR = 10
  const PT = 10
  const PB = 20
  const IW = W - PL - PR
  const IH = H - PT - PB

  const xCoord = (t: number) => PL + ((t - curMinX) / (curMaxX - curMinX || 1)) * IW
  const yCoord = (e: number) => PT + (1 - (e - minE) / (maxE - minE || 1)) * IH

  // Regression line coords clamped to chart bounds
  const regX1 = xCoord(curMinX)
  const regY1 = yCoord(intercept + slope * curMinX)
  const regX2 = xCoord(curMaxX)
  const regY2 = yCoord(intercept + slope * curMaxX)

  // Average efficiency baseline Y
  const avgY = yCoord(avgEff)

  // Optimal zone (18°C to 22°C)
  const optX1 = Math.max(PL, xCoord(18))
  const optX2 = Math.min(PL + IW, xCoord(22))
  const optW = Math.max(0, optX2 - optX1)

  // Y-axis grid lines (3 steps)
  const midE = Math.round((minE + maxE) / 2)
  const yTicks = [minE, midE, maxE]

  // X-axis grid lines (dynamic based on current zoom range)
  const span = curMaxX - curMinX
  const step = span > 25 ? 10 : span > 12 ? 5 : 2
  const firstTick = Math.ceil(curMinX / step) * step
  const xTicks: number[] = []
  for (let t = firstTick; t <= curMaxX; t += step) {
    xTicks.push(t)
  }

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const mouseSvgX = ((e.clientX - rect.left) / rect.width) * W
    if (mouseSvgX < PL || mouseSvgX > PL + IW) return

    const factor = e.deltaY < 0 ? 0.75 : 1.3
    const currentSpan = curMaxX - curMinX
    const newSpan = Math.max(6, Math.min(fullMaxX - fullMinX, currentSpan * factor))

    if (newSpan >= (fullMaxX - fullMinX) * 0.98) {
      setZoomRange(null)
      return
    }

    const cursorRatio = Math.max(0, Math.min(1, (mouseSvgX - PL) / IW))
    const cursorT = curMinX + cursorRatio * currentSpan
    let newMin = cursorT - cursorRatio * newSpan
    let newMax = newMin + newSpan

    if (newMin < fullMinX) {
      newMax += fullMinX - newMin
      newMin = fullMinX
    }
    if (newMax > fullMaxX) {
      newMin -= newMax - fullMaxX
      newMax = fullMaxX
    }
    setZoomRange([newMin, newMax])
  }

  // Mouse drag & magnetic snapping
  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const mouseSvgX = ((e.clientX - rect.left) / rect.width) * W
    hasDraggedRef.current = false
    dragStartRef.current = { x: mouseSvgX, minX: curMinX, maxX: curMaxX }
    setIsDragging(true)
  }

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const mouseSvgX = ((e.clientX - rect.left) / rect.width) * W
    const mouseSvgY = ((e.clientY - rect.top) / rect.height) * H

    // If dragging to pan
    if (isDragging && dragStartRef.current) {
      if (Math.abs(mouseSvgX - dragStartRef.current.x) > 3) {
        hasDraggedRef.current = true
      }
      const dxPx = mouseSvgX - dragStartRef.current.x
      const dt = -((dxPx / IW) * (dragStartRef.current.maxX - dragStartRef.current.minX))
      let newMin = dragStartRef.current.minX + dt
      let newMax = dragStartRef.current.maxX + dt
      if (newMin < fullMinX) {
        newMax += fullMinX - newMin
        newMin = fullMinX
      }
      if (newMax > fullMaxX) {
        newMin -= newMax - fullMaxX
        newMax = fullMaxX
      }
      setZoomRange([newMin, newMax])
      return
    }

    // Magnetic nearest-point snapping (within 24px)
    if (mouseSvgX >= PL - 10 && mouseSvgX <= PL + IW + 10 && mouseSvgY >= PT - 5 && mouseSvgY <= PT + IH + 15) {
      let closest: Activity | null = null
      let minDist = 24
      for (const d of drives) {
        const cx = xCoord(d.outsideTemp!)
        const cy = yCoord(d.effWhKm!)
        const dist = Math.hypot(mouseSvgX - cx, mouseSvgY - cy)
        if (dist < minDist) {
          minDist = dist
          closest = d
        }
      }
      setHoveredDrive(closest)
    } else {
      setHoveredDrive(null)
    }
  }

  const handleMouseUp = () => {
    if (!hasDraggedRef.current && hoveredDrive) {
      onSelectActivity?.(hoveredDrive.id)
    }
    setIsDragging(false)
    dragStartRef.current = null
  }

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, minHeight: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', flexShrink: 1, minWidth: 0 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>
            Temp vs Efficiency
          </span>
          <span style={{ fontSize: 9, color: 'var(--muted-3)', fontFamily: "'JetBrains Mono',monospace", whiteSpace: 'nowrap' }}>
            ({drives.length})
          </span>
        </div>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4.5,
            fontSize: 9.5,
            fontFamily: "'JetBrains Mono',monospace",
            fontWeight: 600,
            color: 'var(--type-active-text)',
            background: 'var(--type-active)',
            border: '1px solid var(--border-type-active)',
            padding: '2px 7px',
            borderRadius: 6,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--type-active-text)', flexShrink: 0 }}>
            <path d="M9.5 7.5V3.5a1.5 1.5 0 0 0-3 0v4a3 3 0 1 0 3 0z" />
            <circle cx="8" cy="11.5" r="1.2" fill="currentColor" />
          </svg>
          <span style={{ whiteSpace: 'nowrap' }}>
            {slope < 0 ? `+${coldPenalty10C} Wh/km / -10°C` : `+${slope.toFixed(1)} Wh/km / °C`}
          </span>
        </div>
      </div>

      {/* SVG Scatter Plot */}
      <svg
        width="100%"
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        style={{
          overflow: 'hidden',
          cursor: isDragging ? 'grabbing' : zoomRange ? 'grab' : 'crosshair',
          userSelect: 'none'
        }}
        onWheel={handleWheel}
        onDoubleClick={() => setZoomRange(null)}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          handleMouseUp()
          setHoveredDrive(null)
        }}
      >
        {/* Clip path to keep dots inside chart area when zoomed */}
        <defs>
          <clipPath id="chart-area-clip">
            <rect x={PL} y={PT} width={IW} height={IH} />
          </clipPath>
        </defs>

        {/* Optimal Climate Sweet Spot (18°C–22°C) */}
        {optW > 0 && (
          <g clipPath="url(#chart-area-clip)">
            <rect
              x={optX1}
              y={PT}
              width={optW}
              height={IH}
              fill="var(--type-active)"
              fillOpacity={0.35}
              rx={3}
            />
            <text
              x={optX1 + optW / 2}
              y={PT + 10}
              textAnchor="middle"
              fontSize="7"
              fill="var(--muted-3)"
              fontFamily="'JetBrains Mono',monospace"
              letterSpacing="0.04em"
            >
              18–22°C OPTIMAL
            </text>
          </g>
        )}

        {/* Fleet Average Baseline */}
        {avgY >= PT && avgY <= PT + IH && (
          <g>
            <line
              x1={PL}
              y1={avgY}
              x2={PL + IW}
              y2={avgY}
              stroke="var(--border)"
              strokeWidth="1"
              strokeDasharray="2 2"
              opacity={0.7}
            />
            <text
              x={PL + IW - 2}
              y={avgY - 3}
              textAnchor="end"
              fontSize="7.5"
              fill="var(--muted-3)"
              fontFamily="'JetBrains Mono',monospace"
            >
              avg {avgEff}
            </text>
          </g>
        )}

        {/* Horizontal gridlines */}
        {yTicks.map((val) => {
          const y = yCoord(val)
          return (
            <g key={`y-${val}`}>
              <line x1={PL} y1={y} x2={PL + IW} y2={y} stroke="var(--border)" strokeDasharray="3 3" opacity={0.6} />
              <text x={PL - 5} y={y + 3} textAnchor="end" fontSize="8.5" fill="var(--muted-3)" fontFamily="'JetBrains Mono',monospace">
                {val}
              </text>
            </g>
          )
        })}

        {/* Vertical gridlines */}
        {xTicks.map((val) => {
          const x = xCoord(val)
          if (x < PL || x > PL + IW) return null
          return (
            <g key={`x-${val}`}>
              <line x1={x} y1={PT} x2={x} y2={PT + IH} stroke="var(--border)" strokeDasharray="3 3" opacity={0.4} />
              <text x={x} y={PT + IH + 14} textAnchor="middle" fontSize="8.5" fill="var(--muted-3)" fontFamily="'JetBrains Mono',monospace">
                {val}°
              </text>
            </g>
          )
        })}

        {/* Regression Line (Unified Clean White) */}
        <g clipPath="url(#chart-area-clip)">
          <line
            x1={regX1}
            y1={regY1}
            x2={regX2}
            y2={regY2}
            stroke="rgba(255, 255, 255, 0.7)"
            strokeWidth="1.6"
            strokeDasharray="4 3"
          />
        </g>

        {/* Scatter Dots */}
        <g clipPath="url(#chart-area-clip)">
          {drives.map((d) => {
            const cx = xCoord(d.outsideTemp!)
            const cy = yCoord(d.effWhKm!)
            const isHovered = hoveredDrive?.id === d.id
            return (
              <circle
                key={d.id}
                cx={cx}
                cy={cy}
                r={isHovered ? 4.8 : 3.2}
                fill={isHovered ? '#6ee7b7' : '#3ecf8e'}
                fillOpacity={isHovered ? 1 : 0.65}
                stroke={isHovered ? '#ffffff' : '#131b2e'}
                strokeWidth={isHovered ? 1.4 : 0.8}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectActivity?.(d.id)
                }}
                style={{ cursor: 'pointer', transition: 'r 0.12s ease, fill 0.12s ease' }}
              />
            )
          })}
        </g>
      </svg>

      {/* Footer / Interactive Inspector */}
      {hoveredDrive ? (
        <div
          onClick={() => onSelectActivity?.(hoveredDrive.id)}
          title="Click to jump to this drive in Recent Activity"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 3, padding: '3px 8px', background: 'var(--type-active)', border: '1px solid var(--border-type-active)', borderRadius: 5, fontSize: 9, fontFamily: "'JetBrains Mono',monospace", color: 'var(--text-strong)', cursor: 'pointer' }}
        >
          <span style={{ fontWeight: 600, color: 'var(--type-active-text)' }}>{hoveredDrive.title || 'Drive'} ↗</span>
          <span>
            {hoveredDrive.outsideTemp?.toFixed(1)}°C · <strong style={{ color: 'var(--type-active-text)' }}>{hoveredDrive.effWhKm} Wh/km</strong> · {hoveredDrive.km?.toFixed(1)} km
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 3, fontSize: 8.5, color: 'var(--muted-3)', fontFamily: "'JetBrains Mono',monospace" }}>
          <span>Y: Wh/km</span>
          <span style={{ color: 'var(--text-strong)', opacity: 0.85 }}>--- Efficiency Trendline</span>
          {zoomRange !== null ? (
            <button
              onClick={() => setZoomRange(null)}
              style={{
                fontSize: 8.5,
                fontFamily: "'JetBrains Mono',monospace",
                fontWeight: 600,
                color: 'var(--type-active-text)',
                background: 'var(--type-active)',
                border: '1px solid var(--border-type-active)',
                borderRadius: 4,
                padding: '1px 6px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                lineHeight: '1.2'
              }}
              title="Reset Zoom to full range (or double-click chart)"
            >
              ↺ Reset Zoom
            </button>
          ) : (
            <span>X: Temp (°C)</span>
          )}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Component: Monthly Charging Source Split (Stacked SVG Bars)
 * ------------------------------------------------------------------------- */
function ChargingSourceSplit({ activities }: { activities?: Activity[] }) {
  const charges = (activities || []).filter((a) => a.kind === 'charge' && (a.kWh ?? 0) > 0)

  type MonthData = {
    month: string
    solarKwh: number
    gridKwh: number
    destKwh: number
    dcKwh: number
    totalKwh: number
  }

  const byMonth: Record<string, MonthData> = {}
  let totalSolarKwh = 0
  let totalDestKwh = 0
  let grandTotalKwh = 0

  for (const c of charges) {
    const d = new Date(c.date)
    const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (!byMonth[mKey]) {
      byMonth[mKey] = { month: mKey, solarKwh: 0, gridKwh: 0, destKwh: 0, dcKwh: 0, totalKwh: 0 }
    }
    const kwh = c.kWh ?? 0
    grandTotalKwh += kwh
    byMonth[mKey].totalKwh += kwh

    if (c.category === 'supercharger') {
      byMonth[mKey].dcKwh += kwh
    } else if (c.category === 'destination' || (c.costState === 'free' && c.category !== 'home')) {
      byMonth[mKey].destKwh += kwh
      totalDestKwh += kwh
    } else {
      // Home charging (geofence Home or category 'home')
      // Contracted off-peak valley grid tariff is ~0.08 EUR/kWh
      const cost = c.cost ?? 0
      if (cost <= 0 || c.costState === 'solar') {
        byMonth[mKey].solarKwh += kwh
        totalSolarKwh += kwh
      } else {
        // Mixed solar + grid
        const gridKwh = Math.min(kwh, cost / 0.08)
        const solarKwh = Math.max(0, kwh - gridKwh)
        byMonth[mKey].gridKwh += gridKwh
        byMonth[mKey].solarKwh += solarKwh
        totalSolarKwh += solarKwh
      }
    }
  }

  const months = Object.values(byMonth)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6)

  const freePct = grandTotalKwh > 0 ? ((totalSolarKwh + totalDestKwh) / grandTotalKwh) * 100 : 0

  if (months.length === 0) {
    return (
      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px', textAlign: 'center', color: 'var(--muted-2)', fontSize: 11 }}>
        No charging session data available in this range.
      </div>
    )
  }

  const W = 360
  const H = 140
  const PL = 30
  const PR = 10
  const PT = 10
  const PB = 20
  const IW = W - PL - PR
  const IH = H - PT - PB

  const maxKwh = Math.max(...months.map((m) => m.totalKwh), 15)
  const barW = Math.min(30, (IW / months.length) * 0.6)
  const step = IW / months.length

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const fmtMonthLabel = (mStr: string) => {
    const parts = mStr.split('-')
    if (parts.length < 2) return mStr
    const mIdx = parseInt(parts[1], 10) - 1
    return monthNames[mIdx] ?? parts[1]
  }

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <div>
          <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em' }}>
            {loc('chargingSources') ?? 'Charging Source Split'}
          </span>
        </div>
        <div style={{
          fontSize: 10,
          fontFamily: "'JetBrains Mono',monospace",
          fontWeight: 600,
          color: 'var(--text-strong)',
          background: 'var(--chip)',
          border: '1px solid var(--border)',
          padding: '2px 7px',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          gap: 4
        }}>
          <span style={{ color: '#3ecf8e', fontSize: 10 }}>⚡</span>
          <span>{freePct.toFixed(1)}% Free Energy</span>
        </div>
      </div>

      {/* Stacked Bar SVG */}
      <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} style={{ overflow: 'visible' }}>
        {/* Y Gridlines */}
        {[0, Math.round(maxKwh / 2), Math.round(maxKwh)].map((val) => {
          const y = PT + (1 - val / maxKwh) * IH
          return (
            <g key={`gy-${val}`}>
              <line x1={PL} y1={y} x2={PL + IW} y2={y} stroke="var(--border)" strokeDasharray="3 3" opacity={0.5} />
              <text x={PL - 5} y={y + 3} textAnchor="end" fontSize="8.5" fill="var(--muted-3)" fontFamily="'JetBrains Mono',monospace">
                {val}
              </text>
            </g>
          )
        })}

        {/* Bars */}
        {months.map((m, idx) => {
          const x = PL + idx * step + (step - barW) / 2
          const scaleY = (k: number) => (k / maxKwh) * IH

          const hSolar = scaleY(m.solarKwh)
          const hDest = scaleY(m.destKwh)
          const hGrid = scaleY(m.gridKwh)
          const hDc = scaleY(m.dcKwh)

          let currY = PT + IH

          currY -= hSolar
          const ySolar = currY

          currY -= hDest
          const yDest = currY

          currY -= hGrid
          const yGrid = currY

          currY -= hDc
          const yDc = currY

          return (
            <g key={m.month}>
              {/* Solar segment */}
              {hSolar > 0 && (
                <rect x={x} y={ySolar} width={barW} height={hSolar} fill="#00e676" opacity={0.9} rx={hDest + hGrid + hDc === 0 ? 3 : 0}>
                  <title>{`${m.month} Home Solar: ${m.solarKwh.toFixed(1)} kWh (${((m.solarKwh / (m.totalKwh || 1)) * 100).toFixed(0)}%)`}</title>
                </rect>
              )}
              {/* Dest segment */}
              {hDest > 0 && (
                <rect x={x} y={yDest} width={barW} height={hDest} fill="#00e5ff" opacity={0.9} rx={hGrid + hDc === 0 ? 3 : 0}>
                  <title>{`${m.month} Free Destination: ${m.destKwh.toFixed(1)} kWh`}</title>
                </rect>
              )}
              {/* Grid segment */}
              {hGrid > 0 && (
                <rect x={x} y={yGrid} width={barW} height={hGrid} fill="#5f7fd6" opacity={0.85} rx={hDc === 0 ? 3 : 0}>
                  <title>{`${m.month} Home Grid: ${m.gridKwh.toFixed(1)} kWh`}</title>
                </rect>
              )}
              {/* DC segment */}
              {hDc > 0 && (
                <rect x={x} y={yDc} width={barW} height={hDc} fill="#ef4444" opacity={0.9} rx={3}>
                  <title>{`${m.month} Supercharger / DC: ${m.dcKwh.toFixed(1)} kWh`}</title>
                </rect>
              )}

              {/* Month label */}
              <text x={x + barW / 2} y={PT + IH + 14} textAnchor="middle" fontSize="9" fill="var(--muted-2)" fontFamily="'JetBrains Mono',monospace">
                {fmtMonthLabel(m.month)}
              </text>
            </g>
          )
        })}
      </svg>

      {/* Legend */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 9, color: 'var(--muted)', flexWrap: 'wrap', gap: 4 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#00e676' }} />
          Solar Free
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#00e5ff' }} />
          Dest. Free
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#5f7fd6' }} />
          Home Grid
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#ef4444' }} />
          DC Fast
        </span>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Component: Data Integrity & Coverage Audit (High Readability Typography)
 * ------------------------------------------------------------------------- */
function DataCoverageCard({
  summary,
  lifetimeSummary,
  economics,
  activities,
  onFilterUnpriced,
}: {
  summary: Summary | null
  lifetimeSummary?: Summary | null
  economics?: EconomicsData | null
  activities?: Activity[]
  onFilterUnpriced?: () => void
}) {
  const odoKm = economics?.odometer_km ?? 15859.49
  const loggedKm = lifetimeSummary?.distance_km ?? summary?.distance_km ?? 15212.15
  const pctLogged = odoKm > 0 ? Math.min(100, (loggedKm / odoKm) * 100) : 100
  const unloggedKm = Math.max(0, odoKm - loggedKm)

  const charges = (activities || []).filter((a) => a.kind === 'charge')
  const totalSessions = Math.max(charges.length, economics?.lifetime_charging_sessions ?? 0)
  const pricedCharges = charges.filter((c) => c.costState === 'paid' || c.costState === 'solar' || c.costState === 'free').length
  const activeCharges = charges.filter((c) => c.costState === 'active').length
  const unpricedCharges = charges.filter((c) => c.costState === 'unknown').length
  const finishedCharges = Math.max(0, charges.length - activeCharges)

  return (
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em', marginBottom: 10 }}>
        {loc('dataCoverage') ?? 'Data Coverage & Integrity'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {/* Car Life Coverage */}
        <div style={{ background: 'var(--chip)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
          <div style={{ fontSize: 10.5, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            {loc('trackedLife') ?? 'Car Life Tracked'}
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#3ecf8e', marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>
            {pctLogged.toFixed(1)}%
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-strong)', marginTop: 2, fontFamily: "'JetBrains Mono',monospace" }}>
            {fmtInt(Math.round(loggedKm))} / {fmtInt(Math.round(odoKm))} km
          </div>
          {/* Progress bar */}
          <div style={{ width: '100%', height: 5, background: 'rgba(255,255,255,0.08)', borderRadius: 3, marginTop: 7, overflow: 'hidden' }}>
            <div style={{ width: `${pctLogged}%`, height: '100%', background: '#3ecf8e', borderRadius: 3 }} />
          </div>
          <div style={{ fontSize: 10, color: 'var(--muted-2)', marginTop: 5 }}>
            ~{fmtInt(Math.round(unloggedKm))} km prior to logging
          </div>
        </div>

        {/* Charging Cost Audit */}
        <div style={{ background: 'var(--chip)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
          <div style={{ fontSize: 10.5, color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 600 }}>
            {loc('chargingAudit') ?? 'Charging Sessions'}
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-strong)', marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>
            {totalSessions} <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>total</span>
          </div>
          <div style={{ fontSize: 11, color: '#3ecf8e', marginTop: 2, fontWeight: 600 }}>
            ✓ {pricedCharges} priced in view
          </div>
          <div style={{ width: '100%', height: 5, background: 'rgba(255,255,255,0.08)', borderRadius: 3, marginTop: 7, overflow: 'hidden' }}>
            <div
              style={{
                width: `${finishedCharges > 0 ? (pricedCharges / finishedCharges) * 100 : 100}%`,
                height: '100%',
                background: unpricedCharges === 0 ? '#3ecf8e' : '#5f7fd6',
                borderRadius: 3,
              }}
            />
          </div>
          <div style={{ fontSize: 10, color: unpricedCharges > 0 ? '#f59e0b' : '#3ecf8e', marginTop: 5, fontWeight: 600 }}>
            {unpricedCharges > 0 ? (
              <button
                type="button"
                onClick={onFilterUnpriced}
                style={{ background: 'transparent', border: 'none', padding: 0, color: '#f59e0b', fontSize: 10, fontWeight: 600, cursor: onFilterUnpriced ? 'pointer' : 'default', textDecoration: onFilterUnpriced ? 'underline' : 'none', textUnderlineOffset: 2 }}
              >
                {`⚠️ ${unpricedCharges} unpriced micro-session${unpricedCharges === 1 ? '' : 's'}`}
              </button>
            ) : activeCharges > 0 ? (
              `● ${activeCharges} charging now`
            ) : (
              '✓ 100% priced & verified'
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------
 * Main KpiGrid Component
 * ------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------
 * Component: Standby & Sentry Drain Breakdown
 * ------------------------------------------------------------------------- */
function StandbyDrainPanel({ standby, loading }: { standby: StandbyDrain | null; loading: boolean }) {
  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--muted)', fontSize: 12 }}>
        Computing phantom standby drain…
      </div>
    )
  }
  if (!standby) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--muted)', fontSize: 12 }}>
        No standby telemetry for this period.
      </div>
    )
  }

  const homeDraw = standby.home_sleep_hours > 0 ? Math.round((standby.home_sleep_kwh / standby.home_sleep_hours) * 1000) : 13
  const awayDraw = standby.away_sentry_hours > 0 ? Math.round((standby.away_sentry_kwh / standby.away_sentry_hours) * 1000) : 235
  const sleepPct = standby.parked_hours > 0 ? Math.round((standby.home_sleep_hours / standby.parked_hours) * 100) : 98

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Banner KPI */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 10,
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '12px 14px',
        }}
      >
        <div>
          <div style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Total Standby Loss
          </div>
          <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: '#ffb74d', marginTop: 2 }}>
            {standby.total_kwh} <span style={{ fontSize: 12, color: 'var(--muted)' }}>kWh</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted-2)', marginTop: 2 }}>
            {standby.total_cost_eur.toFixed(2)} € real charging cost
          </div>
        </div>

        <div>
          <div style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Total Parked Time
          </div>
          <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: 'var(--text-strong)', marginTop: 2 }}>
            {fmtInt(Math.round(standby.parked_hours))} <span style={{ fontSize: 12, color: 'var(--muted)' }}>hrs</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted-2)', marginTop: 2 }}>
            {standby.sessions_count} park sessions
          </div>
        </div>

        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: 9, marginTop: 2 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Average Drain Rate
            </div>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 700, color: standby.avg_watts < 25 ? '#3ecf8e' : '#ffb74d', marginTop: 2 }}>
              {standby.avg_watts} <span style={{ fontSize: 12, color: 'var(--muted)' }}>W</span>
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#3ecf8e', fontWeight: 600, textAlign: 'right' }}>
            {sleepPct}% parked time asleep
          </div>
        </div>
      </div>

      {/* Split Comparison: Home Sleep vs Away/Sentry */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        {/* Home Sleep Card */}
        <div
          style={{
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '12px 14px',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 14 }}>🏠</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>Home Deep Sleep</span>
            </div>
            <span style={{ fontSize: 9.5, padding: '2px 6px', borderRadius: 4, background: 'rgba(62, 207, 142, 0.12)', color: '#3ecf8e', border: '1px solid rgba(62, 207, 142, 0.3)', fontWeight: 700 }}>
              Low Drain (~{homeDraw} W)
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
            <div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 18, fontWeight: 700, color: '#3ecf8e' }}>
                {standby.home_sleep_kwh} <span style={{ fontSize: 11, color: 'var(--muted)' }}>kWh</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
                {standby.home_sleep_cost_eur.toFixed(2)} € (at ~{(standby.home_rate_eur ?? 0.022).toFixed(3)} €/kWh real)
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 14, fontWeight: 600, color: 'var(--text-strong)' }}>
                {fmtInt(Math.round(standby.home_sleep_hours))} hrs
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--muted-2)' }}>
                Vehicle in deep sleep
              </div>
            </div>
          </div>
        </div>

        {/* Away & Sentry Active Card */}
        <div
          style={{
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '12px 14px',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 14 }}>🛡️</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-strong)' }}>Away & Sentry Active</span>
            </div>
            <span style={{ fontSize: 9.5, padding: '2px 6px', borderRadius: 4, background: 'rgba(95, 127, 214, 0.15)', color: '#5f7fd6', border: '1px solid rgba(95, 127, 214, 0.3)', fontWeight: 700 }}>
              Active (~{awayDraw} W)
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }}>
            <div>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 18, fontWeight: 700, color: '#5f7fd6' }}>
                {standby.away_sentry_kwh} <span style={{ fontSize: 11, color: 'var(--muted)' }}>kWh</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
                {standby.away_sentry_cost_eur.toFixed(2)} € (at ~{(standby.away_rate_eur ?? 0.177).toFixed(3)} €/kWh real)
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 14, fontWeight: 600, color: 'var(--text-strong)' }}>
                {fmtInt(Math.round(standby.away_sentry_hours))} hrs
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--muted-2)' }}>
                Surveillance / computer active
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function KpiGrid({ summary, lifetimeSummary, economics, units, label, activities, onSelectActivity, onFilterUnpriced, initialView, initialInsightTab, carId, win, onBmsActiveChange, bmsState }: Props) {
  const [view, setView] = useState<'telemetry' | 'economics' | 'insights'>(initialView ?? 'telemetry')
  const [insightTab, setInsightTab] = useState<'scatter' | 'sources' | 'coverage' | 'standby' | 'bms'>(initialInsightTab ?? 'sources')
  const [standby, setStandby] = useState<StandbyDrain | null>(null)
  const [loadingStandby, setLoadingStandby] = useState(false)

  useEffect(() => {
    onBmsActiveChange?.(view === 'insights' && insightTab === 'bms')
  }, [view, insightTab, onBmsActiveChange])

  useEffect(() => {
    if (insightTab === 'standby' && !standby) {
      setLoadingStandby(true)
      api.standby(carId ?? null, win ?? {})
        .then(res => setStandby(res))
        .catch(() => {})
        .finally(() => setLoadingStandby(false))
    }
  }, [insightTab, carId, win])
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

  // Staleness check: flagged if using fallback, missing timestamp, or upstream feed date is >24h old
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
    <div style={{ flex: view === 'insights' && insightTab === 'bms' ? '1 1 auto' : '0 0 auto', minHeight: 0, overflowY: view === 'insights' && insightTab === 'bms' ? 'auto' : 'visible', padding: '14px 18px 12px' }}>
      {/* Top Bar: View Switcher and Range Label */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8 }}>
        <div style={{ display: 'flex', gap: 2, background: 'var(--chip)', padding: '2px 3px', borderRadius: 8, border: '1px solid var(--border)', flexShrink: 0 }}>
          <button
            onClick={() => setView('telemetry')}
            style={{
              padding: '3px 7px',
              fontSize: 10,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: view === 'telemetry' ? 'var(--card)' : 'transparent',
              color: view === 'telemetry' ? 'var(--text-strong)' : 'var(--muted)',
              cursor: 'pointer',
              boxShadow: view === 'telemetry' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
            }}
          >
            {loc('telemetry')}
          </button>
          <button
            onClick={() => setView('economics')}
            style={{
              padding: '3px 7px',
              fontSize: 10,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: view === 'economics' ? 'var(--card)' : 'transparent',
              color: view === 'economics' ? 'var(--text-strong)' : 'var(--muted)',
              cursor: 'pointer',
              boxShadow: view === 'economics' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
            }}
          >
            {loc('economicsShort') === 'economicsShort' ? 'Economics' : loc('economicsShort')}
          </button>
          <button
            onClick={() => setView('insights')}
            style={{
              padding: '3px 7px',
              fontSize: 10,
              fontWeight: 600,
              borderRadius: 6,
              border: 'none',
              background: view === 'insights' ? 'var(--card)' : 'transparent',
              color: view === 'insights' ? 'var(--text-strong)' : 'var(--muted)',
              cursor: 'pointer',
              boxShadow: view === 'insights' ? '0 1px 3px rgba(0,0,0,0.2)' : 'none',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
            }}
          >
            {loc('insights') === 'insights' ? 'Insights' : loc('insights')}
          </button>
        </div>
        <div style={{ flexShrink: 0, fontSize: 9.5, fontFamily: "'JetBrains Mono',monospace", color: 'var(--muted-3)', background: 'var(--chip)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 6px', whiteSpace: 'nowrap' }}>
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
      ) : view === 'economics' ? (
        /* Economics & Savings Grid */
        <div>
          {/* Subheader: Gas 95 price & staleness indicator */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, fontSize: 11 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
              <span>{loc('gas95')}:</span>
              <span style={{ fontFamily: "'JetBrains Mono',monospace", fontWeight: 600, color: 'var(--text-strong)' }}>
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

          {/* ICE Baseline Selector (Compact, Saloon, SUV) */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {(['compact', 'saloon', 'suv'] as const).map((b) => {
              const active = baseline === b
              return (
                <button
                  key={b}
                  onClick={() => setBaseline(b)}
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 8,
                    fontSize: 11,
                    fontFamily: "'JetBrains Mono',monospace",
                    fontWeight: active ? 600 : 500,
                    border: active ? '1px solid var(--border-type-active)' : '1px solid var(--border-chip)',
                    background: active ? 'var(--type-active)' : 'transparent',
                    color: active ? 'var(--type-active-text)' : 'var(--muted-2)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    textAlign: 'center',
                  }}
                >
                  {baselines[b]}L {b === 'saloon' ? '★ Saloon' : b === 'compact' ? 'Compact' : 'SUV'}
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
                <span style={{ fontWeight: 600, color: 'var(--text-strong)' }}>{gasCostPer100.toFixed(2)} €</span>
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
      ) : (
        /* Insights: Compact Sub-Tabs (Preserving Activity Feed Space) */
        <div>
          {/* Sub-selector pills */}
          <div style={{ display: 'flex', gap: 3, background: 'var(--chip)', padding: 3, borderRadius: 8, border: '1px solid var(--border)', marginBottom: 10 }}>
            <button
              onClick={() => setInsightTab('sources')}
              title="Solar & Charging Sources"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '4px 2px',
                fontSize: 9.5,
                fontWeight: insightTab === 'sources' ? 600 : 500,
                borderRadius: 6,
                border: insightTab === 'sources' ? '1px solid var(--border-type-active)' : '1px solid transparent',
                background: insightTab === 'sources' ? 'var(--type-active)' : 'transparent',
                color: insightTab === 'sources' ? 'var(--type-active-text)' : 'var(--muted-2)',
                cursor: 'pointer',
                boxShadow: insightTab === 'sources' ? '0 1px 3px rgba(0,0,0,0.25)' : 'none',
                transition: 'all 0.15s ease',
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" style={{ opacity: insightTab === 'sources' ? 1 : 0.65, flexShrink: 0 }}>
                <circle cx="8" cy="8" r="3.2" />
                <path d="M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3" />
              </svg>
              <span>Sources</span>
            </button>
            <button
              onClick={() => setInsightTab('scatter')}
              title="Temperature vs Consumption Efficiency"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '4px 2px',
                fontSize: 9.5,
                fontWeight: insightTab === 'scatter' ? 600 : 500,
                borderRadius: 6,
                border: insightTab === 'scatter' ? '1px solid var(--border-type-active)' : '1px solid transparent',
                background: insightTab === 'scatter' ? 'var(--type-active)' : 'transparent',
                color: insightTab === 'scatter' ? 'var(--type-active-text)' : 'var(--muted-2)',
                cursor: 'pointer',
                boxShadow: insightTab === 'scatter' ? '0 1px 3px rgba(0,0,0,0.25)' : 'none',
                transition: 'all 0.15s ease',
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: insightTab === 'scatter' ? 1 : 0.65, flexShrink: 0 }}>
                <path d="M9.5 7.5V3.5a1.5 1.5 0 0 0-3 0v4a3 3 0 1 0 3 0z" />
                <circle cx="8" cy="11.5" r="1.2" fill="currentColor" />
              </svg>
              <span>Temp/Wh</span>
            </button>
            <button
              onClick={() => setInsightTab('coverage')}
              title="Geographic Coverage"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '4px 2px',
                fontSize: 9.5,
                fontWeight: insightTab === 'coverage' ? 600 : 500,
                borderRadius: 6,
                border: insightTab === 'coverage' ? '1px solid var(--border-type-active)' : '1px solid transparent',
                background: insightTab === 'coverage' ? 'var(--type-active)' : 'transparent',
                color: insightTab === 'coverage' ? 'var(--type-active-text)' : 'var(--muted-2)',
                cursor: 'pointer',
                boxShadow: insightTab === 'coverage' ? '0 1px 3px rgba(0,0,0,0.25)' : 'none',
                transition: 'all 0.15s ease',
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: insightTab === 'coverage' ? 1 : 0.65, flexShrink: 0 }}>
                <path d="M8 1.5l5.5 2.5v4c0 3.5-2.5 6-5.5 7-3-1-5.5-3.5-5.5-7v-4L8 1.5z" />
                <path d="M6 8l1.5 1.5 3-3" />
              </svg>
              <span>Coverage</span>
            </button>
            <button
              onClick={() => setInsightTab('standby')}
              title="Standby Drain & Vampire Loss"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '4px 2px',
                fontSize: 9.5,
                fontWeight: insightTab === 'standby' ? 600 : 500,
                borderRadius: 6,
                border: insightTab === 'standby' ? '1px solid var(--border-type-active)' : '1px solid transparent',
                background: insightTab === 'standby' ? 'var(--type-active)' : 'transparent',
                color: insightTab === 'standby' ? 'var(--type-active-text)' : 'var(--muted-2)',
                cursor: 'pointer',
                boxShadow: insightTab === 'standby' ? '0 1px 3px rgba(0,0,0,0.25)' : 'none',
                transition: 'all 0.15s ease',
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: insightTab === 'standby' ? 1 : 0.65, flexShrink: 0 }}>
                <path d="M2 4h12v8H2z" />
                <path d="M14 7h1v2h-1" />
                <path d="M5 7v2M8 7v2" />
              </svg>
              <span>Standby</span>
            </button>
            <button
              onClick={() => setInsightTab('bms')}
              title="BMS Calibration Coach"
              style={{
                flex: 1,
                minWidth: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '4px 2px',
                fontSize: 9.5,
                fontWeight: insightTab === 'bms' ? 600 : 500,
                borderRadius: 6,
                border: insightTab === 'bms' ? '1px solid var(--border-type-active)' : '1px solid transparent',
                background: insightTab === 'bms' ? 'var(--type-active)' : 'transparent',
                color: insightTab === 'bms' ? 'var(--type-active-text)' : 'var(--muted-2)',
                cursor: 'pointer',
                boxShadow: insightTab === 'bms' ? '0 1px 3px rgba(0,0,0,0.25)' : 'none',
                transition: 'all 0.15s ease',
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: insightTab === 'bms' ? 1 : 0.65, flexShrink: 0 }}>
                <path d="M9 1.5L4 9h4l-1 5.5L12 7H8l1-5.5z" />
              </svg>
              <span>BMS</span>
            </button>
          </div>

          {/* Active Insight Panel */}
          {insightTab === 'sources' ? (
            <ChargingSourceSplit activities={activities} />
          ) : insightTab === 'scatter' ? (
            <TempEfficiencyScatter activities={activities} onSelectActivity={onSelectActivity} />
          ) : insightTab === 'standby' ? (
            <StandbyDrainPanel standby={standby} loading={loadingStandby} />
          ) : insightTab === 'bms' ? (
            bmsState ? (
              <BmsCalibrationPanel {...bmsState} />
            ) : null
          ) : (
            <DataCoverageCard onFilterUnpriced={onFilterUnpriced} summary={summary} lifetimeSummary={lifetimeSummary} economics={economics} activities={activities} />
          )}
        </div>
      )}
    </div>
  )
}
