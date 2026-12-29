import { onMounted, onUnmounted, ref } from 'vue'

// On phones the curve and the timeline often start below the fold. Pause the
// finite CSS animations there, without restarting them when scrolling back.
export function useVisibleMotion() {
  const scene = ref<SVGSVGElement>()
  const visible = ref(false)
  let observer: IntersectionObserver | undefined

  onMounted(() => {
    if (!scene.value) return
    if (!('IntersectionObserver' in window)) {
      visible.value = true
      return
    }
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) visible.value = entry.intersectionRatio >= .6
    }, { threshold: .6 })
    observer.observe(scene.value)
  })
  onUnmounted(() => observer?.disconnect())
  return { scene, visible }
}
