export interface FaqItem {
  question: string
  answer: string
}

/** Texto para o JSON-LD: links viram seu rótulo e a sintaxe Markdown é removida. */
function plainText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-+*]|\d+[.)])[ \t]+/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function heading(line: string): { level: number; text: string } | null {
  const match = /^[ \t]{0,3}(#{2,3})(?!#)(?:[ \t]+(.*?))?[ \t]*$/.exec(line)
  if (!match) return null
  return {
    level: match[1]!.length,
    text: (match[2] ?? '').replace(/[ \t]+#+$/, '').trim(),
  }
}

/** Extrai as perguntas respondidas da seção final de FAQ de um artigo em Markdown. */
export function extractFaq(markdown: string): FaqItem[] {
  const items: FaqItem[] = []
  let inFaq = false
  let question = ''
  let answerLines: string[] = []

  const collect = () => {
    const answer = plainText(answerLines.join('\n'))
    if (question && answer) items.push({ question, answer })
    answerLines = []
  }

  for (const line of (markdown ?? '').split(/\r?\n/)) {
    const current = heading(line)
    if (!inFaq) {
      if (current?.level === 2 && /^(?:perguntas frequentes|faq)$/i.test(current.text)) inFaq = true
      continue
    }

    if (current) {
      collect()
      if (current.level === 2) break
      question = plainText(current.text)
      continue
    }
    if (question) answerLines.push(line)
  }
  if (inFaq) collect()
  return items
}
