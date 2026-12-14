import type { Request } from 'express';
import { z } from 'zod';

export const ok = <T>(data: T, meta?: Record<string, unknown>) => (meta ? { data, meta } : { data });

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export const skipTake = (page: number, pageSize: number) => ({ skip: (page - 1) * pageSize, take: pageSize });

export const parse = <T extends z.ZodType>(schema: T, value: unknown): z.infer<T> => schema.parse(value);

export const clientIp = (req: Request) => req.ip ?? null;

/** Route params are always strings in our routes. */
export const param = (req: Request, name: string) => String(req.params[name] ?? '');
