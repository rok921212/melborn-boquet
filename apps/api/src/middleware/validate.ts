import type { Request } from "express";
import type { z } from "zod";

/** Parse and return typed data; ZodErrors are turned into 400s by the error handler. */
export const parseBody = <T extends z.ZodType>(schema: T, req: Request): z.infer<T> =>
  schema.parse(req.body);

export const parseQuery = <T extends z.ZodType>(schema: T, req: Request): z.infer<T> =>
  schema.parse(req.query);
