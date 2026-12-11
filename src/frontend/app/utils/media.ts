// Regras de upload espelhadas do backend (apps/media): validar antes poupa um envio de 10 MB.
export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif'
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024

/** Mensagem de erro em pt-BR se o arquivo não serve; null se está ok. */
export function checkImageFile(file: { type: string; size: number; name?: string }): string | null {
  if (!MEDIA_ACCEPT.split(',').includes(file.type)) return 'Formato não aceito. Use JPEG, PNG, WEBP ou GIF.'
  if (file.size > MEDIA_MAX_BYTES) return 'Imagem acima de 10 MB.'
  return null
}
