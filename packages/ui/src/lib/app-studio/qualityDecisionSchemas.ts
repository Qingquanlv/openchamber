import { z } from 'zod';

export const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const choice = z.enum(['known_issue', 'not_issue', 'fix_now']);
export type IssueDecision = { issue_id: string; decision: z.infer<typeof choice> };
export const decisionResult = z.object({
  action: z.enum(['diagnose', 'repair_adapter']).optional(),
  diagnosis_id: digest.optional(),
  diagnosis_round: z.number().int().positive().optional(),
  diagnosis_ids: z.array(z.string()).optional(),
  ok: z.literal(true),
  slice_id: z.string(),
  report_sha256: digest,
  dispatch_id: digest.nullable(),
  fix_now: z.array(z.string()),
});
export const approvalResult = z.object({ ok: z.literal(true), report_sha256: digest });
