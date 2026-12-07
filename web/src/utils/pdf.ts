// El PDF del estado de cuenta se lee aquí, en el navegador, y al Worker solo
// va el texto: sacar texto de un PDF no cabe en los 10 ms de CPU del plan
// gratis. Es el mismo pdf-parse que usaba el backend Nest, en su build web.
// Se carga solo al importar (pdf.js pesa ~1 MB y su worker ~2 MB).
export async function textoDePdf(file: Blob): Promise<string> {
  const { PDFParse } = await import('pdf-parse')
  // El worker no está en el "exports" del paquete; se toma el archivo directo.
  PDFParse.setWorker(new URL('../../node_modules/pdf-parse/dist/pdf-parse/web/pdf.worker.mjs', import.meta.url).href)
  const parser = new PDFParse({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    return (await parser.getText()).text
  } finally {
    await parser.destroy()
  }
}
