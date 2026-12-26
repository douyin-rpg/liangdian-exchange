export class AppError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}

export function notFound(message = '请求的内容不存在') {
  return new AppError('NOT_FOUND', message, 404);
}

export function unauthorized(message = '请先进入演示账户') {
  return new AppError('UNAUTHORIZED', message, 401);
}
