// Regras de upload espelhadas do backend (apps/media): validar antes poupa um envio de 10 MB.
export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024

/** Mensagem de erro em pt-BR se o arquivo não serve; null se está ok. */
export function checkImageFile(file: { type: string; size: number; name?: string }): string | null {
  if (!MEDIA_ACCEPT.split(',').includes(file.type)) return 'Formato não aceito. Use JPEG, PNG, WEBP ou GIF.'
  if (file.size > MEDIA_MAX_BYTES) return 'Imagem acima de 10 MB.'
  return null
}

/** Largura máxima guardada pelo backend (MEDIA_MAX_WIDTH): acima disso, reduzir no navegador poupa memória do servidor. */
export const MEDIA_MAX_WIDTH = 2400
const SHRINKABLE = ['image/jpeg', 'image/png', 'image/webp']

/** Tamanho final mantendo a proporção; null se a imagem já cabe. */
export function shrinkTarget(width: number, height: number, maxWidth = MEDIA_MAX_WIDTH): { width: number; height: number } | null {
  if (width <= maxWidth) return null
  return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) }
}

/**
 * Reduz no navegador fotos maiores que a largura guardada (ex.: 7296x4288 de câmera), antes do envio.
 * Decodificar 30+ MP no servidor estoura a memória do container. GIF fica como está (o servidor guarda só
 * o primeiro quadro). Sem suporte a createImageBitmap/canvas ou em qualquer falha, devolve o arquivo original.
 */
export async function shrinkImageForUpload(file: File, maxWidth = MEDIA_MAX_WIDTH): Promise<File> {
  if (!SHRINKABLE.includes(file.type) || typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const target = shrinkTarget(bitmap.width, bitmap.height, maxWidth)
    if (!target) return file
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, target.width, target.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
    if (!blob || blob.type !== 'image/webp') return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.webp'
    return new File([blob], name, { type: 'image/webp' })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}
