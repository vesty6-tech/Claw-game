// Android and most browsers expose the Vibration API. iOS Safari does not, but since
// iOS 18 toggling a native switch input plays the system haptic, so we click a hidden one.
// Safari only honours that from inside a click handler, not from pointerdown or from
// events pushed by the server.
export const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

export function vibrate(pattern: number | number[]) {
  try { if (canVibrate) navigator.vibrate(pattern) } catch { /* haptics are a nicety */ }
}

// A press asks for a tap; it is played when the finger lifts (touchend / click), which
// Safari treats as a user gesture even if the button got disabled in between.
let pending = false
export function requestTap() {
  if (!canVibrate) pending = true
}
if (!canVibrate && typeof document !== 'undefined') {
  const flush = () => {
    if (!pending) return
    pending = false
    iosTap()
  }
  document.addEventListener('touchend', flush, { capture: true, passive: true })
  document.addEventListener('click', flush, { capture: true })
}

function iosTap() {
  try {
    const label = document.createElement('label')
    label.ariaHidden = 'true'
    label.style.display = 'none'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    label.appendChild(input)
    document.head.appendChild(label)
    label.click()
    label.remove()
  } catch { /* haptics are a nicety */ }
}
