<script setup lang="ts">
/**
 * Confirmação em <dialog> nativo (modal: foco preso, Esc fecha, fundo inerte).
 *
 *   <AdminConfirmDialog v-model:open="askDelete" title="Excluir artigo?" destructive
 *     confirm-label="Excluir" :loading="deleting" @confirm="remove">
 *     Esta ação não pode ser desfeita.
 *   </AdminConfirmDialog>
 *
 * O diálogo NÃO se fecha ao confirmar: quem usa fecha (`open = false`) quando a
 * ação terminar, e `loading` trava os botões nesse meio tempo. Cancelar, Esc e
 * clique no fundo emitem `cancel` e `update:open(false)`. Ao abrir, o foco vai
 * para "Cancelar" se `destructive` (evita Enter acidental) ou para "Confirmar";
 * ao fechar, volta para o elemento que abriu. Use `wide` quando o conteúdo for
 * um formulário.
 */
const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    message?: string
    confirmLabel?: string
    cancelLabel?: string
    destructive?: boolean
    loading?: boolean
    /** Diálogo mais largo (560px), para conteúdo com formulário. */
    wide?: boolean
    /** Ainda mais largo (960px), para editores com prévia ao lado. */
    xwide?: boolean
  }>(),
  { confirmLabel: 'Confirmar', cancelLabel: 'Cancelar' },
)
const emit = defineEmits<{ confirm: []; cancel: []; 'update:open': [open: boolean] }>()

const dlg = ref<HTMLDialogElement>()
const cancelBtn = ref<HTMLButtonElement>()
const confirmBtn = ref<HTMLButtonElement>()
const uid = useId()
let opener: HTMLElement | null = null

watch(
  () => props.open,
  async (open) => {
    const d = dlg.value
    if (!d) return
    if (open && !d.open) {
      opener = document.activeElement as HTMLElement | null
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
      await nextTick()
      ;(props.destructive ? cancelBtn : confirmBtn).value?.focus()
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
      opener?.focus?.()
      opener = null
    }
  },
  { flush: 'post' },
)
onMounted(() => {
  if (props.open) dlg.value && (typeof dlg.value.showModal === 'function' ? dlg.value.showModal() : dlg.value.setAttribute('open', ''))
})

function cancel() {
  if (props.loading) return
  emit('cancel')
  emit('update:open', false)
}

// Esc dispara `cancel` no <dialog>; o fechamento é controlado pelo `open`.
function onNativeCancel(e: Event) {
  e.preventDefault()
  cancel()
}
// Clique no backdrop chega com o próprio <dialog> como alvo.
function onClick(e: MouseEvent) {
  if (e.target === dlg.value) cancel()
}
</script>

<template>
  <dialog ref="dlg" class="dialog" :class="{ wide, xwide }" :aria-labelledby="`${uid}-t`" :aria-describedby="`${uid}-d`" @cancel="onNativeCancel" @click="onClick">
    <div class="box">
      <h2 :id="`${uid}-t`" class="title">{{ title }}</h2>
      <div :id="`${uid}-d`" class="msg"><slot>{{ message }}</slot></div>
      <div class="buttons">
        <button ref="cancelBtn" type="button" class="btn btn-ghost btn-sm" :disabled="loading" @click="cancel">{{ cancelLabel }}</button>
        <button
          ref="confirmBtn"
          type="button"
          class="btn btn-sm"
          :class="{ 'btn-danger': destructive }"
          :disabled="loading"
          :aria-busy="loading"
          @click="emit('confirm')"
        >
          {{ loading ? 'Aguarde…' : confirmLabel }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dialog { width: min(440px, calc(100% - 32px)); max-height: calc(100dvh - 32px); overflow-x: hidden; overflow-y: auto; padding: 0; border: 0; border-radius: var(--radius); background: var(--white); color: var(--ink); box-shadow: 0 24px 70px rgba(0, 0, 0, 0.35); }
.dialog.wide { width: min(560px, calc(100% - 32px)); }
.dialog.xwide { width: min(980px, calc(100% - 32px)); }
.dialog::backdrop { background: rgba(5, 5, 5, 0.6); }
.box { padding: 24px; }
.title { font-size: 18px; font-weight: 650; letter-spacing: -0.02em; }
.msg { min-width: 0; margin-top: 8px; font-size: 14.5px; color: var(--muted); }
.buttons { display: flex; justify-content: flex-end; gap: 10px; margin-top: 24px; }
</style>
