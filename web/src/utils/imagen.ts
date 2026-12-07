// La foto del ticket se achica en el navegador antes de enviarla (como la app
// nativa con maxWidth/quality): el Worker acepta hasta 1.5 MB de data URL.
export const MAX_MB = 1.5
const LADO = 1200

/** Lado mayor a LADO px como máximo, sin agrandar. */
export function medidas(w: number, h: number, lado = LADO) {
  const k = Math.min(1, lado / Math.max(w, h))
  return { w: Math.round(w * k), h: Math.round(h * k) }
}

export async function aDataUrl(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file) // respeta la orientación EXIF de la cámara
  const { w, h } = medidas(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  return canvas.toDataURL('image/jpeg', 0.6)
}
