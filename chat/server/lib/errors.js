
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'Требуется авторизация') => new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Недостаточно прав') => new HttpError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Не найдено') => new HttpError(404, 'NOT_FOUND', message);
export const conflict = (message) => new HttpError(409, 'CONFLICT', message);
export const tooMany = (message = 'Слишком много запросов, попробуйте позже') =>
  new HttpError(429, 'RATE_LIMITED', message);

export function isUniqueViolation(err) {
  return typeof err?.message === 'string' && err.message.includes('UNIQUE constraint failed');
}
