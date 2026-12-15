<script setup lang="ts">
import type { AvatarFocus } from '~~/shared/types/personas'
import { avatarImageStyle, AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN, DEFAULT_AVATAR_FOCUS, dragFocus, normalizeFocus } from '~/utils/personas'

/**
 * Editor de enquadramento da foto: arraste (mouse ou toque) para mover, controle "Zoom" para
 * aproximar. Teclado: setas movem 1%, + e − dão zoom. Não recorta o arquivo: só gera `{ x, y, zoom }`.
 */
const props = defineProps<{ src: string; modelValue: AvatarFocus }>()
const emit = defineEmits<{ 'update:modelValue': [focus: AvatarFocus] }>()

const uid = useId()
const hintId = `framing-hint-${uid}`
const SIZE = 180
const KEY_STEP = 1
const ZOOM_STEP = 0.1

const circle = ref<HTMLElement>()
const natural = ref<{ w: number; h: number } | null>(null)
const failed = ref(false)
watch(() => props.src, () => {
  natural.value = null
  failed.value = false
})

const focus = computed(() => normalizeFocus(props.modelValue))
const imgStyle = computed(() => avatarImageStyle(focus.value))
const set = (f: Partial<AvatarFocus>) => emit('update:modelValue', normalizeFocus({ ...focus.value, ...f }))
const round = (n: number) => Math.round(n * 100) / 100

function onLoad(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.naturalWidth && img.naturalHeight) natural.value = { w: img.naturalWidth, h: img.naturalHeight }
}

/** Quanto a foto sobra do círculo em cada eixo (object-fit: cover), em px. */
function ranges(box: number) {
  const n = natural.value
  if (!n) return { x: box, y: box }
  const ar = n.w / n.h
  return { x: (ar > 1 ? box * ar - box : 0) || box, y: (ar < 1 ? box / ar - box : 0) || box }
}

let drag: { id: number; px: number; py: number; start: AvatarFocus } | null = null
const dragging = ref(false)
function onDown(e: PointerEvent) {
  if (e.button > 0) return
  drag = { id: e.pointerId, px: e.clientX, py: e.clientY, start: focus.value }
  dragging.value = true
  circle.value?.setPointerCapture?.(e.pointerId)
  circle.value?.focus()
  e.preventDefault()
}
function onMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  const box = circle.value?.clientWidth || SIZE
  const r = ranges(box)
  emit('update:modelValue', dragFocus(drag.start, e.clientX - drag.px, e.clientY - drag.py, r.x, r.y))
}
function onUp(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) return
  drag = null
  dragging.value = false
  circle.value?.releasePointerCapture?.(e.pointerId)
}

function onKey(e: KeyboardEvent) {
  const f = focus.value
  // Seta para a direita move a foto para a direita: x diminui.
  const moves: Record<string, Partial<AvatarFocus>> = {
    ArrowRight: { x: f.x - KEY_STEP },
    ArrowLeft: { x: f.x + KEY_STEP },
    ArrowDown: { y: f.y - KEY_STEP },
    ArrowUp: { y: f.y + KEY_STEP },
    '+': { zoom: round(f.zoom + ZOOM_STEP) },
    '=': { zoom: round(f.zoom + ZOOM_STEP) },
    '-': { zoom: round(f.zoom - ZOOM_STEP) },
    _: { zoom: round(f.zoom - ZOOM_STEP) },
  }
  const next = moves[e.key]
  if (!next) return
  e.preventDefault()
  set(next)
}

const zoomLabel = computed(() => `${focus.value.zoom.toFixed(1).replace('.', ',')}×`)
const centered = computed(() => JSON.stringify(focus.value) === JSON.stringify(DEFAULT_AVATAR_FOCUS))
</script>

<template>
  <div class="framing">
    <p :id="hintId" class="hint">Arraste a foto para mover; use as setas do teclado (1%) e + / − para o zoom.</p>
    <div
      ref="circle"
      class="circle"
      :class="{ dragging }"
      role="group"
      tabindex="0"
      aria-label="Enquadramento da foto"
      :aria-describedby="hintId"
      :style="{ width: `${SIZE}px`, height: `${SIZE}px` }"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @keydown="onKey"
    >
      <img v-if="!failed" :src="src" alt="" draggable="false" :style="imgStyle" @load="onLoad" @error="failed = true">
    </div>
    <div class="zoom">
      <label :for="`zoom-${uid}`">Zoom</label>
      <input
        :id="`zoom-${uid}`"
        type="range"
        :min="AVATAR_ZOOM_MIN"
        :max="AVATAR_ZOOM_MAX"
        step="0.05"
        :value="focus.zoom"
        :aria-valuetext="zoomLabel"
        @input="set({ zoom: Number(($event.target as HTMLInputElement).value) })"
      >
      <output :for="`zoom-${uid}`">{{ zoomLabel }}</output>
    </div>
    <button type="button" class="btn btn-ghost btn-sm reset" :disabled="centered" @click="emit('update:modelValue', { ...DEFAULT_AVATAR_FOCUS })">Centralizar</button>
  </div>
</template>

<style scoped>
.framing { display: grid; justify-items: start; gap: 10px; max-width: 100%; min-width: 0; }
.hint { font-size: 12.5px; color: var(--muted); }
.circle {
  position: relative;
  max-width: 100%;
  overflow: hidden;
  border-radius: 50%;
  background: var(--mint);
  cursor: grab;
  touch-action: none;
  user-select: none;
  outline-offset: 3px;
}
.circle.dragging { cursor: grabbing; }
.circle img { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.zoom { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 280px; font-size: 13px; font-weight: 600; }
.zoom input { flex: 1; min-width: 0; accent-color: var(--green); }
.zoom output { min-width: 3ch; font-variant-numeric: tabular-nums; color: var(--muted); }
</style>
