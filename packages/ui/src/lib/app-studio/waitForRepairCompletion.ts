import { getRuntimeKey } from '@/lib/runtime-switch';
import { delay } from '@/lib/timing/delay';
import { appStudioApi } from './apiClient';

export async function waitForRepairCompletion(
  sliceId: string, targetDir: string, round: number, runtimeKey: string, isPending: () => boolean,
  afterOrder = 0, adapterDigest?: string,
): Promise<boolean> {
  const current = () => getRuntimeKey() === runtimeKey && isPending();
  const deadline = Date.now() + 45 * 60_000;
  while (current() && Date.now() < deadline) {
    const insights = await appStudioApi.getInsights(targetDir, sliceId).catch(() => null);
    if (!current()) return false;
    if (adapterDigest && insights) {
      const summary = insights.quality_report_summary;
      if (insights.slice_id !== sliceId || insights.diagnosis_route !== 'repair_adapter' ||
          insights.lifecycle === 'paused' || summary?.report_sha256 !== adapterDigest ||
          summary.closure_state !== 'repair_required' || summary.sealed) return false;
      const healer = insights.attempts.find((attempt) => attempt.order > afterOrder);
      if (healer && healer.state !== 'running')
        return healer.role === 'troubleshooter' && healer.stage === 'verify' && healer.state === 'completed';
    }
    const latest = insights?.attempts.filter((attempt) => attempt.role === 'implement' && attempt.stage === 'implement').at(-1);
    if (!adapterDigest && insights?.slice_id === sliceId && insights.implementation_round > round &&
        latest && latest.order > afterOrder && latest.state !== 'running') {
      return latest.state === 'completed';
    }
    await delay(2500);
  }
  return false;
}
