import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Please log in to continue.') => new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const unprocessable = (code: string, message: string, details?: unknown) => new AppError(422, code, message, details);
export const serviceUnavailable = (code: string, message: string) => new AppError(503, code, message);

export function zodDetails(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new AppError(404, 'ROUTE_NOT_FOUND', 'Route not found.'));

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = new AppError(400, 'VALIDATION_ERROR', 'Some fields are invalid.', zodDetails(err));
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') e = new AppError(409, 'CONFLICT', 'That record already exists.');
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') e = new AppError(404, 'NOT_FOUND', 'Record not found.');
  else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') e = new AppError(409, 'IN_USE', 'This record is still referenced by other data.');
  else if (err?.type === 'entity.too.large') e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  else if (err?.type === 'entity.parse.failed') e = new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  else e = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please try again.');

  if (e.status >= 500) req.log?.error({ err }, 'request failed');
  else req.log?.debug({ code: e.code }, e.message);

  res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.details !== undefined ? { details: e.details } : {}) } });
};
