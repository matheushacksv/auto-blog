<script setup lang="ts">
// Como está na Receita (nome fantasia: Grupo Enriquecedor).
const EMPRESA = {
  razaoSocial: 'Enriquecedor Ltda',
  cnpj: '66.891.934/0001-79',
  cidade: 'Garopaba, SC',
}

const site = useSiteLinks()

const links = [
  { label: 'Voltar ao início', to: '/' },
  { label: 'Artigos', to: '/artigos' },
  { label: 'Grupo Enriquecedor', href: site.site },
  { label: 'Análise do comercial', href: site.analise },
]

const ano = new Date().getFullYear()
const linhaEmpresa = [EMPRESA.razaoSocial, `CNPJ ${EMPRESA.cnpj}`, EMPRESA.cidade].join(' · ')
</script>

<template>
  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <img class="footer-logo" src="/logo-completo.webp" alt="Grupo Enriquecedor" width="220" height="29" loading="lazy">
          <p>
            Assessoria comercial e treinamento prático de vendas. Estruturamos processos comerciais e
            treinamos equipes de vendas na prática.
          </p>
          <a class="insta-btn" :href="site.instagram" target="_blank" rel="noopener">
            <AppIcon name="instagram" :size="18" />
            Acompanhe no Instagram
          </a>
        </div>
        <nav class="footer-links" aria-label="Rodapé">
          <NuxtLink v-for="l in links" :key="l.label" :to="l.to ?? l.href" :external="!!l.href">{{ l.label }}</NuxtLink>
        </nav>
      </div>
      <div class="copyright">
        <span>© {{ ano }} Grupo Enriquecedor. Todos os direitos reservados.</span>
        <span>{{ linhaEmpresa }}</span>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  padding: 65px 0 34px;
  background: var(--black);
  color: #ecf2ec;
}
.footer-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 60px;
  align-items: start;
}
.footer-logo {
  width: 220px;
  height: auto;
}
.footer-grid p {
  max-width: 430px;
  margin-top: 16px;
  font-size: 13px;
  color: var(--on-dark-muted);
}

.insta-btn {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-top: 22px;
  padding: 12px 20px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  transition: border-color 0.2s, background 0.2s;
}
.insta-btn:hover {
  border-color: var(--green);
  background: rgba(23, 184, 103, 0.1);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 20px;
  font-size: 13px;
}
.footer-links a:hover { color: var(--green); }

.copyright {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  margin-top: 52px;
  padding-top: 23px;
  border-top: 1px solid rgba(255, 255, 255, 0.13);
  font-size: 11px;
  color: #a5b4a8;
}

@media (max-width: 760px) {
  /* Espaço para a barra fixa de CTA não cobrir o CNPJ. */
  .site-footer { padding-bottom: 120px; }
  .footer-grid { grid-template-columns: 1fr; gap: 25px; }
  .footer-links { justify-content: flex-start; }
  .copyright { flex-direction: column; gap: 5px; }
}
</style>
