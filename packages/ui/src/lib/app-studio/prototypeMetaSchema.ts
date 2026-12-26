import { z } from 'zod';

export const studioPrototypeMetaSchema = z.object({
  schema_version: z.string().default('1'),
  slice_id: z.string(),
  roles: z
    .array(
      z.object({
        actor_id: z.string(),
        label: z.string(),
        role: z.string(),
        authenticated: z.boolean().default(true),
        available: z.boolean().default(true),
        landing_path: z.string().nullable().optional(),
      }),
    )
    .default([]),
  routes: z
    .array(
      z.object({
        path: z.string(),
        label: z.string(),
        roles: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});

export type StudioPrototypeMeta = z.infer<typeof studioPrototypeMetaSchema>;
