import { joinBlogUrl } from '../../shared/utils/url'

/**
 * DECISÃO DE NEGÓCIO, não técnica: quais robôs de IA podem ler o blog.
 * `purpose` separa treino de modelos (GPTBot, ClaudeBot, Google-Extended,
 * CCBot) de motores de resposta/busca e agentes a pedido do usuário
 * (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot),
 * que citam e linkam a fonte. Hoje tudo liberado; para barrar só o treino,
 * troque `allow` para false nas linhas 'training'.
 */
export const AI_CRAWLERS: { agent: string; purpose: 'training' | 'answer'; allow: boolean }[] = [
  { agent: 'GPTBot', purpose: 'training', allow: true },
  { agent: 'OAI-SearchBot', purpose: 'answer', allow: true },
  { agent: 'ChatGPT-User', purpose: 'answer', allow: true },
  { agent: 'ClaudeBot', purpose: 'training', allow: true },
  { agent: 'Claude-SearchBot', purpose: 'answer', allow: true },
  { agent: 'Claude-User', purpose: 'answer', allow: true },
  { agent: 'PerplexityBot', purpose: 'answer', allow: true },
  { agent: 'Google-Extended', purpose: 'training', allow: true },
  { agent: 'CCBot', purpose: 'training', allow: true },
]

/** Áreas que nenhum robô deve visitar: JSON de backend e o admin (SPA + BFF). */
const DISALLOWED = ['/api/', '/admin/', '/admin-api/']

/** robots.txt: tudo liberado menos /api/ (JSON não é página) e o admin. */
export function buildRobots(blogUrl: string, crawlers = AI_CRAWLERS): string {
  const disallow = DISALLOWED.map((p) => `Disallow: ${p}`)
  const lines = ['User-agent: *', ...disallow, '']
  // Um grupo por robô: quando existe grupo específico o `*` deixa de valer,
  // então os Disallow precisam ser repetidos.
  for (const c of crawlers) {
    lines.push(`User-agent: ${c.agent}`, ...(c.allow ? ['Allow: /', ...disallow] : ['Disallow: /']), '')
  }
  lines.push(`Sitemap: ${joinBlogUrl(blogUrl, '/sitemap.xml')}`, '')
  return lines.join('\n')
}
