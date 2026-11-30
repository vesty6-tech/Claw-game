import { useEffect, useRef, useState } from 'react'

// Live countdown to a campaign's opening, shared by the TV card and the phone card.
// Each page styles it: .cd (row), .cd-u (one unit), .cd-n (number), .cd-l (label).

function remaining(to: string) {
  return Math.max(0, new Date(to).getTime() - Date.now())
}

export function Countdown({ to, onDone, className = '' }: { to: string; onDone?: () => void; className?: string }) {
  const [left, setLeft] = useState(() => remaining(to))
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    let fired = false
    let timer: ReturnType<typeof setTimeout>
    // Tick on the second boundary so every display changes digit at the same moment.
    const tick = () => {
      const ms = remaining(to)
      setLeft(ms)
      if (ms <= 0) {
        if (!fired) { fired = true; onDoneRef.current?.() }
        return
      }
      timer = setTimeout(tick, (ms % 1000) || 1000)
    }
    tick()
    return () => clearTimeout(timer)
  }, [to])

  const total = Math.ceil(left / 1000)
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const units: [number, string][] = [
    ...(d > 0 ? [[d, d > 1 ? 'jours' : 'jour'] as [number, string]] : []),
    [h, h > 1 ? 'heures' : 'heure'], [m, 'min'], [s, 'sec'],
  ]
  const label = `Début dans ${d ? `${d} ${units[0][1]}, ` : ''}${h} h ${m} min`

  return (
    <div className={`cd ${className}`} role="timer" aria-label={label}>
      {units.map(([v, l], i) => (
        <div key={i} className="cd-u">
          <span className="cd-n num">{String(v).padStart(2, '0')}</span>
          <span className="cd-l">{l}</span>
        </div>
      ))}
    </div>
  )
}
