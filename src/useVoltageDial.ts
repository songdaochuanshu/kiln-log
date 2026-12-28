import { onMounted, onUnmounted, ref, type ComputedRef } from 'vue'

const limit = 135
const degreesPerVolt = 2 * limit / 220
const clamp = (value: number) => Math.max(0, Math.min(220, value))
export const angle = (value: number) => value * degreesPerVolt - limit

interface Gesture {
  id: number
  x: number
  y: number
  moved: boolean
  degrees?: number
  volts?: number
}

export function useVoltageDial(disabled: ComputedRef<boolean>, reading: ComputedRef<number | undefined>,
  save: (voltage: number) => void) {
  const preview = ref<number>()
  let pointer: Gesture | undefined

  function cancel() {
    pointer = undefined
    preview.value = undefined
  }
  onMounted(() => window.addEventListener('resize', cancel))
  onUnmounted(() => window.removeEventListener('resize', cancel))

  function adjust(event: PointerEvent) {
    if (!pointer || event.pointerId !== pointer.id) return
    const tap = event.type === 'pointerdown'
    if (!tap && !pointer.moved) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5) return
      pointer.moved = true
    }
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (!box.width || !box.height) return
    const x = event.clientX - box.left - box.width / 2
    const y = event.clientY - box.top - box.height / 2
    const radius = Math.hypot(x, y) / box.width
    // Grab the knob at its current setting. The outer scale selects directly.
    if (tap && radius < 0.30) pointer.volts = reading.value
    if (radius < 0.10) {
      // The angle is unstable near the axis. Re-anchor on leaving the centre.
      pointer.degrees = undefined
      return
    }

    const degrees = Math.atan2(x, -y) * 180 / Math.PI
    const previous = pointer.degrees
    if (previous === undefined) {
      if (pointer.volts === undefined) {
        if (Math.abs(degrees) > limit + 5) return
        pointer.volts = clamp((degrees + limit) / degreesPerVolt)
        const step = !tap ? 1 : radius >= 0.37 ? 20 : radius >= 0.30 ? 5 : 1
        preview.value = clamp(Math.round(pointer.volts / step) * step)
      }
    } else if (pointer.volts !== undefined) {
      // Take the short arc across ±180°. Discard overshoot so reversing works immediately.
      const delta = (degrees - previous + 540) % 360 - 180
      pointer.volts = clamp(pointer.volts + delta / degreesPerVolt)
      // Keep sub-volt motion, with a small dead band around each rounding boundary.
      if (preview.value === undefined || Math.abs(pointer.volts - preview.value) >= 0.65) {
        preview.value = Math.round(pointer.volts)
      }
    }
    pointer.degrees = degrees
  }

  function begin(event: PointerEvent) {
    if (disabled.value || pointer || !event.isPrimary || event.button !== 0) return
    const dial = event.currentTarget as HTMLElement
    dial.setPointerCapture(event.pointerId)
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    adjust(event)
  }

  function finish(event: PointerEvent) {
    if (event.pointerId !== pointer?.id) return
    if (event.type !== 'pointerup') return cancel()
    adjust(event)
    pointer = undefined
    commit()
  }

  function key(event: KeyboardEvent) {
    if (disabled.value || pointer) return
    const value = preview.value ?? reading.value ?? 0
    const keys: Record<string, number> = {
      ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1,
      Home: 0, End: 220,
    }
    if (!Object.hasOwn(keys, event.key)) return
    event.preventDefault()
    preview.value = clamp(keys[event.key])
  }

  function commit(value = preview.value) {
    if (pointer || value === undefined) return
    if (!disabled.value) save(value)
    preview.value = undefined
  }

  return { preview, cancel, begin, adjust, finish, key, commit }
}
