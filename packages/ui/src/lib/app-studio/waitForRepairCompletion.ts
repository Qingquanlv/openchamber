import { getRuntimeKey } from '@/lib/runtime-switch';
import { delay } from '@/lib/timing/delay';
import { appStudioApi } from './apiClient';

export async function waitForRepairCompletion(
  sliceId: string, targetDir: string, round: number, runtimeKey: string, isPending: () => boolean,
  afterOrder = 0,
): Promise<boolean> {
  const current = () => getRuntimeKey() === runtimeKey && isPending();
  while (current()) {
    const insights = await appStudioApi.getInsights(targetDir, sliceId).catch(() => null);
    if (!current()) return false;
    const latest = insights?.attempts.filter((attempt) => attempt.role === 'implement' && attempt.stage === 'implement').at(-1);
    if (insights?.slice_id === sliceId && insights.implementation_round > round &&
        latest && latest.order > afterOrder && latest.state !== 'running') {
      return latest.state === 'completed';
    }
    await delay(2500);
  }
  return false;
}
