import type { WorkflowStepView } from '@/hooks/useAppStudioRunInsights';

export type Step = Pick<WorkflowStepView, 'step_number' | 'stage' | 'status'>;
type Group = 0 | 1 | 2 | 3;

const stageGroups = new Map<string, Group>([
  ['clarify', 0], ['ignite', 0],
  ['skeleton', 1], ['spec', 1], ['repro', 1], ['pin', 1], ['spec-review', 1],
  ['implement', 2],
  ['verify', 3], ['issue-analysis', 3], ['exploratory', 3],
]);

export function groupRun<T extends Step>(steps: readonly T[]) {
  const groups: T[][] = [[], [], [], []];
  const quality: T[] = [];
  const ending: T[] = [];
  const other: T[] = [];
  for (const step of [...steps].sort((a, b) => a.step_number - b.step_number)) {
    const group = stageGroups.get(step.stage);
    if (group !== undefined) groups[group].push(step);
    else if (step.stage === 'quality-report') quality.push(step);
    else if (step.stage === 'evolve') ending.push(step);
    else other.push(step);
  }
  return { groups, quality, ending, other };
}

export function focusGroup(steps: readonly Step[]): Group | null {
  let running: Group | null = null;
  let unresolved: Group | null = null;
  let pending: Group | null = null;
  for (const { stage, status } of steps) {
    const group = stageGroups.get(stage);
    if (group === undefined) continue;
    if (status === 'running') {
      if (running === null || group < running) running = group;
    } else if (status === 'waiting' || status === 'blocked' || status === 'failed' || status === 'stale') {
      if (unresolved === null || group < unresolved) unresolved = group;
    } else if (status === 'pending') {
      if (pending === null || group < pending) pending = group;
    }
  }
  return running ?? unresolved ?? pending;
}
