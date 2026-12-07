/** Error con estado HTTP; index.ts lo convierte al mismo JSON de error que
 *  devolvía Nest por default: { statusCode, message, error }. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly messages: string | string[],
    readonly error: string,
  ) {
    super(Array.isArray(messages) ? messages.join('; ') : messages)
  }
}

export const badRequest = (message: string | string[]) => new HttpError(400, message, 'Bad Request')
export const notFound = (message: string) => new HttpError(404, message, 'Not Found')
export const conflict = (message: string) => new HttpError(409, message, 'Conflict')
