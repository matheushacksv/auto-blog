import { afterEach, describe, expect, it, vi } from 'vitest'
import { shrinkImageForUpload, shrinkTarget } from '~/utils/media'

describe('shrinkTarget', () => {
  it('reduz foto de câmera para a largura máxima mantendo a proporção', () => {
    expect(shrinkTarget(7296, 4288)).toEqual({ width: 2400, height: 1411 })
  })
  it('não mexe em imagem que já cabe', () => {
    expect(shrinkTarget(2400, 3000)).toBeNull()
    expect(shrinkTarget(800, 600)).toBeNull()
  })
})

describe('shrinkImageForUpload', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('devolve o original sem createImageBitmap', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    expect(await shrinkImageForUpload(file)).toBe(file)
  })

  it('não reprocessa GIF', async () => {
    const spy = vi.fn()
    vi.stubGlobal('createImageBitmap', spy)
    const file = new File(['x'], 'a.gif', { type: 'image/gif' })
    expect(await shrinkImageForUpload(file)).toBe(file)
    expect(spy).not.toHaveBeenCalled()
  })

  it('devolve o original quando a imagem já cabe', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 800, close })))
    const file = new File(['x'], 'a.webp', { type: 'image/webp' })
    expect(await shrinkImageForUpload(file)).toBe(file)
    expect(close).toHaveBeenCalled()
  })

  it('reduz e converte para WebP quando passa da largura', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 7296, height: 4288, close: vi.fn() })))
    const drawImage = vi.fn()
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({ drawImage, imageSmoothingQuality: 'low' }),
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(['webp'], { type: 'image/webp' })),
    }
    const create = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => (tag === 'canvas' ? canvas as unknown as HTMLElement : create(tag)))
    const out = await shrinkImageForUpload(new File(['x'], 'henrique.webp', { type: 'image/webp' }))
    expect(out.name).toBe('henrique.webp')
    expect(out.type).toBe('image/webp')
    expect([canvas.width, canvas.height]).toEqual([2400, 1411])
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2400, 1411)
    vi.restoreAllMocks()
  })

  it('em falha devolve o original', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('decode') }))
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    expect(await shrinkImageForUpload(file)).toBe(file)
  })
})
