// Android and most browsers expose the Vibration API. iOS Safari does not, but since
// iOS 18 toggling a native switch input plays the system haptic, so we click a hidden one.
// iOS only honours it inside a user gesture: taps work, events pushed by the server do not.
const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

function iosTap() {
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
}

export function haptic(pattern: number | number[]) {
  try {
    if (canVibrate) navigator.vibrate(pattern)
    else iosTap()
  } catch {
    // Haptics are a nicety; never let them break a button press.
  }
}
