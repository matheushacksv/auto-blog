import { describe, expect, it } from 'vitest'
import { extractFaq } from '../../app/utils/faq'

describe('extractFaq', () => {
  it('coleta perguntas e respostas até a próxima seção', () => {
    const markdown = [
      '## Perguntas frequentes',
      '',
      '### Primeira pergunta?',
      '',
      'Primeira resposta.',
      '',
      '### Segunda pergunta?',
      '',
      'Segunda resposta.',
      'Continua na mesma resposta.',
      '',
      '## Conclusão',
      '',
      '### Não pertence ao FAQ',
      'Nem este texto.',
    ].join('\n')

    expect(extractFaq(markdown)).toEqual([
      { question: 'Primeira pergunta?', answer: 'Primeira resposta.' },
      { question: 'Segunda pergunta?', answer: 'Segunda resposta. Continua na mesma resposta.' },
    ])
  })

  it('retorna vazio quando a seção não existe', () => {
    expect(extractFaq('# Título\n\n### Pergunta?\n\nResposta.')).toEqual([])
  })

  it.each(['## Perguntas frequentes', '## PERGUNTAS FREQUENTES', '## Perguntas Frequentes', '## FAQ', '## FaQ'])(
    'reconhece a variação de título %s',
    (title) => {
      expect(extractFaq(`${title}\n\n### Pergunta?\n\nResposta.`)).toEqual([
        { question: 'Pergunta?', answer: 'Resposta.' },
      ])
    },
  )

  it('converte a resposta para texto puro, sem Markdown nem URLs de links', () => {
    const markdown = [
      '## FAQ',
      '### O que é **follow-up**?',
      'Resposta com **negrito**, *ênfase*, `código` e [um link](https://example.com/fonte).',
      '',
      '- primeiro item',
      '- segundo item',
    ].join('\n')

    expect(extractFaq(markdown)).toEqual([
      {
        question: 'O que é follow-up?',
        answer: 'Resposta com negrito, ênfase, código e um link. primeiro item segundo item',
      },
    ])
  })

  it('ignora perguntas sem resposta e perguntas vazias', () => {
    const markdown = [
      '## FAQ',
      '### Sem resposta?',
      '###',
      'Texto sem pergunta.',
      '### Também sem resposta?',
      '### Respondida?',
      'Resposta válida.',
      '### Vazia de Markdown?',
      '** **',
    ].join('\n')

    expect(extractFaq(markdown)).toEqual([{ question: 'Respondida?', answer: 'Resposta válida.' }])
  })
})
