<script setup lang="ts">
import { pausedBadge, type BreakerState } from '~/utils/breaker'

/**
 * Banner do disjuntor armado, com motivo e botão Reativar (com confirmação). `resume` chama
 * `POST /{kind}/{id}/resume`; ao terminar emite `resumed` com o item atualizado.
 */
const props = defineProps<{ kind: 'workflows' | 'agents'; id: number; item: BreakerState; label: string }>()
const emit = defineEmits<{ resumed: [item: unknown] }>()

const api = useAdminApi()
const toast = useToast()
const ask = ref(false)
const busy = ref(false)

async function resume() {
  busy.value = true
  try {
    const out = await api.post<unknown>(`/${props.kind}/${props.id}/resume`)
    toast.success('Reativado.')
    emit('resumed', out)
  } catch (e) {
    toast.error((e as Error).message)
  } finally {
    busy.value = false
    ask.value = false
  }
}
</script>

<template>
  <div v-if="item.paused_at" class="banner" role="alert" data-testid="breaker-banner">
    <AppIcon name="triangle-alert" :size="20" />
    <div class="txt">
      <strong>{{ pausedBadge(item) }}</strong>
      <span v-if="item.paused_reason">{{ item.paused_reason }}</span>
      <NuxtLink v-if="item.paused_link" :to="item.paused_link" class="run-link" data-testid="breaker-run-link">Ver execução que falhou</NuxtLink>
      <small>O agendamento está congelado. Execuções manuais continuam funcionando.</small>
    </div>
    <button type="button" class="btn btn-sm" @click="ask = true">Reativar</button>
    <AdminConfirmDialog v-model:open="ask" :title="`Reativar ${label}?`" confirm-label="Reativar" :loading="busy" @confirm="resume">
      Zera o contador de falhas e volta a seguir o agendamento. Se o problema não foi corrigido, o disjuntor pode armar de novo.
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.banner { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; padding: 14px 18px; border: 1px solid #f0b9b3; border-radius: var(--radius); background: var(--a-danger-bg); color: var(--a-danger); }
.txt { display: grid; flex: 1; gap: 2px; min-width: 0; font-size: 14px; }
.txt span { overflow-wrap: anywhere; }
.run-link { justify-self: start; font-weight: 600; text-decoration: underline; color: inherit; }
.txt small { font-size: 12.5px; opacity: 0.85; }
@media (max-width: 600px) { .banner { flex-wrap: wrap; } .txt { flex-basis: 100%; order: 2; } }
</style>
