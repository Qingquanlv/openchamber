import { expect, test } from 'bun:test';
import { focusGroup, groupRun, type Step } from './runOverview';

function step(stage: string, step_number: number, status: Step['status'] = 'passed'): Step {
  return { stage, step_number, status };
}

test('a passed review keeps the waiting spec in focus and preserves the input order', () => {
  const review = step('spec-review', 5);
  const spec = { ...step('spec', 4, 'waiting'), summary: 'Awaiting confirmation' };
  const steps = [review, spec];
  expect(groupRun(steps).groups).toEqual([[], [spec, review], [], []]);
  expect(focusGroup(steps)).toBe(1);
  expect(steps).toEqual([review, spec]);
});

for (const expected of [
  [['clarify', 'ignite'], ['skeleton', 'spec', 'spec-review'], ['implement'], ['verify', 'issue-analysis', 'exploratory']],
  [['clarify'], ['repro', 'pin', 'spec-review'], ['implement'], ['verify']],
  [['ignite'], ['spec'], ['implement'], []],
]) {
  test(`groups only the supplied stages: ${expected.flat().join(', ')}`, () => {
    const steps = expected.flat().map((stage, index) => step(stage, index + 1));
    expect(groupRun(steps).groups.map(group => group.map(item => item.stage))).toEqual(expected);
  });
}

test('quality, closing and unknown stages stay outside the four groups', () => {
  const quality = step('quality-report', 9, 'blocked');
  const ending = step('evolve', 10, 'pending');
  const unknown = step('future-stage', 8, 'running');
  const steps = [quality, ending, unknown];
  expect(groupRun(steps)).toEqual({ groups: [[], [], [], []], quality: [quality], ending: [ending], other: [unknown] });
  expect(focusGroup(steps)).toBeNull();
  expect(groupRun([]).groups).toEqual([[], [], [], []]);
  expect(focusGroup([])).toBeNull();
});

test('implementation in progress takes priority over previous failures', () => {
  expect(focusGroup([step('verify', 7, 'failed'), step('implement', 6, 'running')])).toBe(2);
  expect(focusGroup([step('spec', 4, 'failed'), step('implement', 6, 'running')])).toBe(2);
});

for (const status of ['waiting', 'blocked', 'failed', 'stale'] as const) {
  test(`${status} takes priority over pending and later issues`, () => {
    expect(focusGroup([step('verify', 7, 'blocked'), step('spec', 4, status), step('ignite', 2, 'pending')])).toBe(1);
  });
}

test('focus falls back to the first pending group and ignores passed and skipped steps', () => {
  const finished = [step('clarify', 1), step('skeleton', 3, 'skipped')];
  expect(focusGroup(finished)).toBeNull();
  expect(focusGroup([...finished, step('verify', 7, 'pending'), step('implement', 6, 'pending')])).toBe(2);
  expect(focusGroup([step('clarify', 1, 'pending')])).toBe(0);
});
