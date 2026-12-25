import React from 'react';
import type { FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';

interface CaseAaTextStepsViewProps {
  activeCase: FlatCaseFlowItem;
  actorLabel: string;
  foldAuthMiddleware: boolean;
  onSelectStep: (label: string, codeLines: string[]) => void;
  onCopied?: (message: string) => void;
}

function isAuthReadStep(step: FlatCaseFlowItem['steps'][number]): boolean {
  if (step.kind !== 'db') return false;
  const cleaned = step.def_ref.trim().replace(/^svc:[^:]+:/i, '').replace(/^(?:table|db):/i, '').toLowerCase();
  const idLower = step.step_id.toLowerCase();
  const op = step.operation.toUpperCase();
  return (!op || op === 'SELECT') && (cleaned === 'user' || cleaned === 'users') && (idLower.includes('auth') || idLower.includes('me'));
}

export const CaseAaTextStepsView: React.FC<CaseAaTextStepsViewProps> = ({
  activeCase,
  actorLabel,
  foldAuthMiddleware,
  onSelectStep,
  onCopied,
}) => {
  const visibleSteps = React.useMemo(
    () => activeCase.steps.filter((s) => !(foldAuthMiddleware && isAuthReadStep(s))),
    [activeCase.steps, foldAuthMiddleware],
  );

  const objectiveText = React.useMemo(() => {
    const parts = [activeCase.given, activeCase.when, activeCase.then].filter(Boolean);
    return parts.length > 0 ? parts.join('；') : activeCase.title;
  }, [activeCase.given, activeCase.then, activeCase.title, activeCase.when]);

  const preconditions = React.useMemo(() => {
    const items: string[] = [
      `数据基线：${activeCase.baseline_id || 'seed0'} (v${activeCase.baseline_version || '1'})`,
      `执行角色：${actorLabel} (${activeCase.auth_actor || 'guest'})`,
    ];
    if (activeCase.ui_route) {
      items.push(`页面入口：${activeCase.ui_route}`);
    }
    for (const g of activeCase.guarantees) {
      items.push(`前置保证：${g}`);
    }
    return items;
  }, [
    activeCase.auth_actor,
    activeCase.baseline_id,
    activeCase.baseline_version,
    activeCase.guarantees,
    activeCase.ui_route,
    actorLabel,
  ]);

  const expectedOutcomes = React.useMemo(() => {
    const items: string[] = [];
    if (activeCase.then) {
      items.push(activeCase.then);
    }
    for (const step of visibleSteps) {
      const text = step.expectation_text || step.summary;
      if (text && !items.includes(text)) {
        items.push(text);
      }
    }
    for (const inv of activeCase.invariants) {
      items.push(`数据不变量：${inv}`);
    }
    for (const ref of activeCase.forbidden_refs) {
      items.push(`禁止触发副作用：${ref}`);
    }
    return items;
  }, [activeCase.forbidden_refs, activeCase.invariants, activeCase.then, visibleSteps]);

  const handleCopyMarkdown = () => {
    const lines = [
      `# ${activeCase.title}`,
      '',
      '## 目标',
      objectiveText,
      '',
      '## 前置条件',
      ...preconditions.map((p) => `- ${p}`),
      '',
      '## 步骤',
      ...visibleSteps.map((s, idx) => {
        const action = s.headline || s.def_ref;
        const expected = s.expectation_text || s.summary;
        return `${idx + 1}. ${action}${expected ? ` · ${expected}` : ''}`;
      }),
      '',
      '## 预期结果',
      ...(expectedOutcomes.length > 0 ? expectedOutcomes.map((e) => `- ${e}`) : ['- 无']),
    ];
    void navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
    onCopied?.(`已复制「${activeCase.title}」的文本用例`);
  };

  return (
    <article
      data-case-aa-text="true"
      className="divide-y divide-border/70 rounded-lg border border-border/70 bg-background"
    >
      <section className="space-y-1.5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h5 className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            目标
          </h5>
          <button
            type="button"
            data-aa-copy-text="true"
            onClick={handleCopyMarkdown}
            className="rounded border border-border/70 bg-muted/40 px-2 py-0.5 text-[0.6875rem] text-foreground transition-colors hover:border-foreground/50"
          >
            复制文本
          </button>
        </div>
        <p className="text-xs leading-relaxed text-foreground">{objectiveText}</p>
      </section>

      <section className="space-y-1.5 p-3.5">
        <h5 className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          前置条件
        </h5>
        <ul className="list-disc space-y-1 ps-4 text-xs leading-relaxed text-foreground">
          {preconditions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-1.5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h5 className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            步骤 ({visibleSteps.length})
          </h5>
          <span className="text-[0.6875rem] text-muted-foreground">点击步骤可引用到左侧对话</span>
        </div>
        {visibleSteps.length === 0 ? (
          <p className="text-xs text-muted-foreground">无</p>
        ) : (
          <ol className="space-y-1 text-xs">
            {visibleSteps.map((step, idx) => {
              const action = step.headline || step.def_ref;
              const expected = step.expectation_text || step.summary;
              return (
                <li key={`${step.step_id}-${idx}`}>
                  <button
                    type="button"
                    data-aa-step={step.step_id}
                    onClick={() =>
                      onSelectStep(`步骤 ${idx + 1} · ${action}`, [
                        `Case: ${activeCase.case_id} (${activeCase.title})`,
                        `Step #${idx + 1}: ${step.step_id} [${step.kind}/${step.phase}]`,
                        `Action: ${action}`,
                        `Ref: ${step.def_ref}`,
                        expected ? `Expected: ${expected}` : '',
                        `Source: ${activeCase.source_path}`,
                      ].filter(Boolean))
                    }
                    className="flex w-full items-start gap-2 rounded-md border border-transparent px-2.5 py-1.5 text-start transition-colors hover:border-border/80 hover:bg-muted/30"
                  >
                    <span className="shrink-0 font-mono font-semibold text-muted-foreground">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="min-w-0 flex-1 leading-relaxed">
                      <span className="font-medium text-foreground">{action}</span>
                      {expected ? <span className="text-muted-foreground"> · {expected}</span> : null}
                      <span className="ms-1.5 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                        {step.def_ref}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="space-y-1.5 p-3.5">
        <h5 className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          预期结果
        </h5>
        {expectedOutcomes.length === 0 ? (
          <p className="text-xs text-muted-foreground">无</p>
        ) : (
          <ul className="list-disc space-y-1 ps-4 text-xs leading-relaxed text-foreground">
            {expectedOutcomes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
};
