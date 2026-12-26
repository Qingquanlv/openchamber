import { z } from 'zod';

export const previewPortSchema = z.number().int().min(1).max(65535).nullish();

export const previewActorSchema = z.object({
  actor_id: z.string(),
  label: z.string(),
  role: z.string(),
  email_env: z.string().nullable().optional(),
  password_env: z.string().nullable().optional(),
  login_path: z.string().nullable().optional(),
  available: z.boolean().default(false),
  authenticated: z.boolean().default(true),
});

export const diagramActorSchema = previewActorSchema.pick({
  actor_id: true,
  label: true,
  role: true,
}).extend({
  preview_actor_id: z.string().nullish(),
  preview_available: z.boolean().nullish(),
});
