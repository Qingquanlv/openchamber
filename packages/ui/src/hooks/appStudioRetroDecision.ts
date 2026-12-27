import { AppStudioApiError } from '@/lib/app-studio/apiClient';

export type RetroDecisionError = 'denied' | 'archiveMismatch' | 'conflict' | 'evidence' | 'failed';

export function retroFailure(cause: unknown): RetroDecisionError {
  if (!(cause instanceof AppStudioApiError)) return 'failed';
  if (cause.status === 401 || cause.status === 403) return 'denied';
  if (cause.status === 422 && cause.message === 'Improvement decisions require the selected archive to be the current delivered slice') {
    return 'archiveMismatch';
  }
  if (cause.message === 'Improvement conflicts with an authored L1 invariant') return 'conflict';
  if (/verified|verification|evidence|candidate|archive|Retro record/i.test(cause.message)) return 'evidence';
  return 'failed';
}
