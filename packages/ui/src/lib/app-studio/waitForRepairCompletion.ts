import { getRuntimeKey } from '@/lib/runtime-switch';
import { delay } from '@/lib/timing/delay';
import { appStudioApi } from './apiClient';

export async function waitForRepairCompletion(
  sliceId: string, targetDir: string, round: number, runtimeKey: string, isPending: () => boolean,
): Promise<boolean> {
  const current = () => getRuntimeKey() === runtimeKey && isPending();
  while (current()) {
    const insights = await appStudioApi.getInsights(targetDir, sliceId).catch(() => null);
    if (!current()) return false;
    const latest = insights?.attempts.filter((attempt) => attempt.role === 'implement').at(-1);
    if (insights && insights.implementation_round > round && latest?.state === 'completed') return true;
    await delay(2500);
  }
  return false;
}
