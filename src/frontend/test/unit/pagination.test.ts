import { describe, expect, it } from 'vitest'
import { PAGE_SIZE, parsePage, queryString, totalPages } from '../../app/utils/pagination'

describe('totalPages', () => {
  it.each([
    [0, 1],
    [1, 1],
    [PAGE_SIZE, 1],
    [PAGE_SIZE + 1, 2],
    [PAGE_SIZE * 3, 3],
  ])('%s artigos -> %s páginas', (count, pages) => {
    expect(totalPages(count)).toBe(pages)
  })

  it('aceita outro tamanho de página', () => {
    expect(totalPages(10, 3)).toBe(4)
  })
})

describe('parsePage', () => {
  it.each([
    ['2', 2],
    [['3', '9'], 3],
    [undefined, 1],
    [null, 1],
    ['0', 1],
    ['-4', 1],
    ['abc', 1],
    ['', 1],
  ])('%j -> %s', (value, page) => {
    expect(parsePage(value)).toBe(page)
  })
})

describe('queryString', () => {
  it.each([
    ['vendas', 'vendas'],
    ['  vendas ', 'vendas'],
    [['a', 'b'], 'a'],
    ['', undefined],
    ['   ', undefined],
    [undefined, undefined],
    [null, undefined],
    [42, undefined],
  ])('%j -> %j', (value, expected) => {
    expect(queryString(value)).toBe(expected)
  })
})
