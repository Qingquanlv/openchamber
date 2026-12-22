import React from 'react';
import type { FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';

interface SequenceParticipant {
  id: string;
  tag: string;
  title: string;
  sub: string;
  focal?: boolean;
  isForbiddenTarget?: boolean;
  hasActivation?: boolean;
}

interface SequenceMessage {
  index: number;
  stepId: string;
  from: string;
  to: string;
  kind: 'call' | 'return';
  label: string;
  detail: string;
  defRef: string;
  focal?: boolean;
  blocked?: boolean;
}

interface CaseSequenceDiagramViewProps {
  activeCase: FlatCaseFlowItem;
  databaseLabel: string;
  actorLabel: string;
  foldAuthMiddleware: boolean;
  onSelectStep: (label: string, codeLines: string[]) => void;
}

function stripRefPrefix(raw: string): string {
  const cleaned = raw.trim().replace(/^svc:[^:]+:/i, '');
  const colonIdx = cleaned.indexOf(':');
  return colonIdx > 0 ? cleaned.slice(colonIdx + 1).trim() : cleaned;
}

function isAuthMiddlewareStep(step: FlatCaseFlowItem['steps'][number]): boolean {
  if (step.kind !== 'db') return false;
  const table = stripRefPrefix(step.def_ref).toLowerCase();
  const idLower = step.step_id.toLowerCase();
  const op = step.operation.toUpperCase();
  const isRead = !op || op === 'SELECT';
  return isRead && (table === 'user' || table === 'users') && (idLower.includes('auth') || idLower.includes('me'));
}

function formatMiddlewareMeta(kind: string): { tag: string; title: string } {
  switch (kind) {
    case 'redis':
      return { tag: 'REDIS · CACHE', title: 'Redis' };
    case 'mq':
      return { tag: 'MQ · BROKER', title: 'Message Queue' };
    case 'email':
      return { tag: 'OUTBOUND · SMTP', title: 'SMTP 邮件' };
    case 'storage':
      return { tag: 'OBJECT · STORAGE', title: '对象存储' };
    case 'http':
      return { tag: 'OUTBOUND · HTTP', title: '外部 HTTP' };
    default:
      return { tag: 'OUTBOUND', title: '外部依赖' };
  }
}

function extractHttpStatus(step: FlatCaseFlowItem['steps'][number]): number | null {
  const source = `${step.summary} ${step.expectation_text}`;
  const match = source.match(/HTTP\s+(\d{3})/i);
  return match ? Number(match[1]) : null;
}

export const CaseSequenceDiagramView: React.FC<CaseSequenceDiagramViewProps> = ({
  activeCase,
  databaseLabel,
  actorLabel,
  foldAuthMiddleware,
  onSelectStep,
}) => {
  const { participants, messages, forbiddenGuardrails, foldedAuthCount } = React.useMemo(() => {
    const rawSteps = activeCase.steps;
    let authFolded = 0;
    const steps = rawSteps.filter((step) => {
      if (foldAuthMiddleware && isAuthMiddlewareStep(step)) {
        authFolded += 1;
        return false;
      }
      return true;
    });

    const hasUi = steps.some((s) => s.kind === 'ui_action' || s.kind === 'ui_expect');
    const hasApi = steps.some((s) => s.kind === 'api');

    // Collect DB lifelines by conn_ref (DB-level, with involved table names in subtitle!)
    const dbTablesByConn = new Map<string, Set<string>>();
    for (const s of steps) {
      if (s.kind === 'db') {
        const conn = s.conn_ref || 'default';
        const tbl = stripRefPrefix(s.def_ref);
        const set = dbTablesByConn.get(conn) ?? new Set<string>();
        if (tbl) set.add(tbl);
        dbTablesByConn.set(conn, set);
      }
    }

    // Also include DB lifeline if forbidden_refs mentions db:* even when no db step executed (e.g. 401 guard)
    const forbiddenDbRefs = activeCase.forbidden_refs.filter((ref) =>
      ref.trim().toLowerCase().startsWith('db:'),
    );
    if (forbiddenDbRefs.length > 0 && dbTablesByConn.size === 0) {
      const tbls = new Set<string>();
      for (const ref of forbiddenDbRefs) {
        const parts = ref.split(':');
        const tbl = parts[parts.length - 1]?.trim();
        if (tbl) tbls.add(tbl);
      }
      dbTablesByConn.set('default', tbls);
    }

    // Collect middleware lifelines by outbound_kind
    const outboundKinds: string[] = [];
    for (const s of steps) {
      if (s.kind === 'outbound') {
        const k = s.outbound_kind || 'outbound';
        if (!outboundKinds.includes(k)) outboundKinds.push(k);
      }
    }

    const parts: SequenceParticipant[] = [
      {
        id: 'actor',
        tag: 'ACTOR · ROLE',
        title: actorLabel,
        sub: activeCase.auth_actor || 'guest',
      },
    ];

    if (hasUi) {
      parts.push({
        id: 'ui',
        tag: 'WEB UI',
        title: activeCase.ui_route || '前端页面',
        sub: 'Browser',
        focal: activeCase.change !== 'existing' && !hasApi,
        hasActivation: true,
      });
    }

    if (hasApi || dbTablesByConn.size > 0 || outboundKinds.length > 0) {
      const firstApi = steps.find((s) => s.kind === 'api');
      parts.push({
        id: 'api',
        tag: 'FASTAPI · API',
        title: firstApi ? stripRefPrefix(firstApi.def_ref) : activeCase.capability_id,
        sub: activeCase.capability_id,
        focal: activeCase.change !== 'existing',
        hasActivation: true,
      });
    }

    for (const [conn, tables] of dbTablesByConn.entries()) {
      const tableSummary = Array.from(tables).slice(0, 3).join(' · ') || 'SQL';
      const title = conn === 'default' ? databaseLabel : `${databaseLabel} (${conn})`;
      parts.push({
        id: `db:${conn}`,
        tag: `${databaseLabel.toUpperCase()} · DB`,
        title,
        sub: forbiddenDbRefs.length > 0 && !steps.some((s) => s.kind === 'db')
          ? `${tableSummary} (禁止触达)`
          : tableSummary,
        isForbiddenTarget: forbiddenDbRefs.length > 0 && !steps.some((s) => s.kind === 'db'),
      });
    }

    for (const kind of outboundKinds) {
      const meta = formatMiddlewareMeta(kind);
      parts.push({
        id: `outbound:${kind}`,
        tag: meta.tag,
        title: meta.title,
        sub: kind,
      });
    }

    // Build chronological sequence messages
    const msgs: SequenceMessage[] = [];
    let lastApiCaller = hasUi ? 'ui' : 'actor';
    let lastApiStep: FlatCaseFlowItem['steps'][number] | null = null;

    for (const step of steps) {
      const headline = step.headline || step.def_ref;
      const detail = step.expectation_text || step.summary || step.def_ref;

      if (step.kind === 'ui_action') {
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: 'actor',
          to: 'ui',
          kind: 'call',
          label: headline,
          detail,
          defRef: step.def_ref,
          focal: activeCase.change !== 'existing',
        });
      } else if (step.kind === 'ui_expect') {
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: 'ui',
          to: 'actor',
          kind: 'return',
          label: headline,
          detail,
          defRef: step.def_ref,
        });
      } else if (step.kind === 'api') {
        const caller = hasUi ? 'ui' : 'actor';
        lastApiCaller = caller;
        lastApiStep = step;
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: caller,
          to: 'api',
          kind: 'call',
          label: stripRefPrefix(step.def_ref),
          detail,
          defRef: step.def_ref,
          focal: activeCase.change !== 'existing',
        });
      } else if (step.kind === 'db') {
        const conn = step.conn_ref || 'default';
        const opPrefix = step.operation ? `${step.operation} ` : '';
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: 'api',
          to: `db:${conn}`,
          kind: 'call',
          label: `${opPrefix}${stripRefPrefix(step.def_ref)}`,
          detail: step.headline || detail,
          defRef: step.def_ref,
        });
      } else if (step.kind === 'outbound') {
        const kind = step.outbound_kind || 'outbound';
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: 'api',
          to: `outbound:${kind}`,
          kind: 'call',
          label: headline,
          detail,
          defRef: step.def_ref,
        });
      } else {
        const target = parts.some((p) => p.id === 'api') ? 'api' : parts[0].id;
        msgs.push({
          index: msgs.length + 1,
          stepId: step.step_id,
          from: 'actor',
          to: target,
          kind: 'call',
          label: headline,
          detail,
          defRef: step.def_ref,
        });
      }
    }

    // Add closing HTTP return message from API -> caller for clean sequence closure
    if (lastApiStep) {
      const status = extractHttpStatus(lastApiStep);
      const isBlocked = status === 401 || status === 403;
      msgs.push({
        index: msgs.length + 1,
        stepId: `${lastApiStep.step_id}:return`,
        from: 'api',
        to: lastApiCaller,
        kind: 'return',
        label: status ? `HTTP ${status}` : '响应返回',
        detail: lastApiStep.expectation_text || lastApiStep.summary || activeCase.then || '返回结果',
        defRef: lastApiStep.def_ref,
        blocked: isBlocked,
      });
    }

    const guardrails = activeCase.forbidden_refs.map((ref) => {
      const lower = ref.toLowerCase();
      let targetId = parts.find((p) => p.id.startsWith('db:'))?.id ?? parts[parts.length - 1]?.id ?? 'api';
      if (lower.startsWith('outbound:')) {
        const matchedOut = parts.find((p) => p.id.startsWith('outbound:'));
        if (matchedOut) targetId = matchedOut.id;
      }
      return { participantId: targetId, ref };
    });

    return {
      participants: parts,
      messages: msgs,
      forbiddenGuardrails: guardrails,
      foldedAuthCount: authFolded,
    };
  }, [activeCase, actorLabel, databaseLabel, foldAuthMiddleware]);

  const count = Math.max(participants.length, 1);
  const indexById = new Map(participants.map((p, idx) => [p.id, idx]));
  const centerPct = (idx: number) => ((idx + 0.5) / count) * 100;

  return (
    <div
      data-case-sequence-diagram="true"
      dir="ltr"
      className="min-w-0 overflow-x-auto rounded-lg border border-border/70 bg-muted/15 p-4"
      style={{
        backgroundImage:
          'linear-gradient(to right, color-mix(in srgb, var(--border) 42%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 42%, transparent) 1px, transparent 1px)',
        backgroundSize: '16px 16px',
      }}
    >
      <div className="min-w-[360px] space-y-4">
        {/* Editorial Blueprint Header */}
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border/70 pb-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.09em] text-amber-600 dark:text-amber-400">
              SEQUENCE · {activeCase.feature_id} / {activeCase.capability_id}
            </div>
            <div className="truncate text-xs font-semibold text-foreground">{activeCase.title}</div>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[0.6875rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-2 border-foreground" />
              调用
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-2 border-amber-500" />
              改动焦点
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground" />
              返回
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-2 border-dashed border-destructive" />
              拦截
            </span>
          </div>
        </div>

        {/* Participant Lifelines Header */}
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${count}, minmax(96px, 1fr))` }}
        >
          {participants.map((p) => (
            <button
              key={p.id}
              type="button"
              data-sequence-participant={p.id}
              onClick={() =>
                onSelectStep(`时序参与者 · ${p.title}`, [
                  `Case: ${activeCase.case_id} (${activeCase.title})`,
                  `Participant: ${p.title} [${p.tag}]`,
                  `Detail: ${p.sub}`,
                  `Source: ${activeCase.source_path}`,
                ])
              }
              className="rounded-md border bg-background px-2.5 py-2 text-start transition-colors hover:border-foreground"
              style={{
                borderColor: p.isForbiddenTarget
                  ? 'var(--destructive)'
                  : p.focal
                    ? 'rgb(245 158 11)'
                    : 'var(--border)',
                borderStyle: p.isForbiddenTarget ? 'dashed' : 'solid',
                borderWidth: p.isForbiddenTarget || p.focal ? '1.5px' : '1px',
              }}
            >
              <div
                className="truncate font-mono text-[0.625rem] font-semibold uppercase tracking-[0.08em]"
                style={{
                  color: p.isForbiddenTarget
                    ? 'var(--destructive)'
                    : p.focal
                      ? 'rgb(217 119 6)'
                      : 'var(--muted-foreground)',
                }}
              >
                {p.tag}
              </div>
              <div className="truncate text-xs font-semibold text-foreground">{p.title}</div>
              <div className="truncate font-mono text-[0.6875rem] text-muted-foreground">{p.sub}</div>
            </button>
          ))}
        </div>

        {/* Lifelines & Sequence Messages */}
        <div className="relative py-3">
          {participants.map((p, idx) => (
            <React.Fragment key={`line-${p.id}`}>
              <div
                data-sequence-lifeline={p.id}
                className="pointer-events-none absolute bottom-0 top-0 -translate-x-1/2"
                style={{
                  left: `${centerPct(idx)}%`,
                  borderLeftWidth: '1px',
                  borderLeftStyle: 'solid',
                  borderLeftColor: p.isForbiddenTarget ? 'var(--destructive)' : 'var(--border)',
                }}
              />
              {p.hasActivation ? (
                <div
                  className="pointer-events-none absolute bottom-2 top-2 w-2 -translate-x-1/2 rounded-xs border bg-background"
                  style={{
                    left: `${centerPct(idx)}%`,
                    borderColor: p.focal ? 'rgb(245 158 11)' : 'var(--border)',
                  }}
                />
              ) : null}
            </React.Fragment>
          ))}

          <div className="relative z-10 space-y-1">
            {messages.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                该用例暂无可展示的时序步骤。
              </div>
            ) : (
              messages.map((msg) => {
                const fromIdx = indexById.get(msg.from) ?? 0;
                const toIdx = indexById.get(msg.to) ?? 0;
                const isSelf = fromIdx === toIdx;
                const leftIdx = Math.min(fromIdx, toIdx);
                const rightIdx = Math.max(fromIdx, toIdx);
                const goingRight = toIdx >= fromIdx;
                const leftPct = isSelf ? Math.max(0, centerPct(fromIdx) - 18) : centerPct(leftIdx);
                const widthPct = isSelf ? 36 : centerPct(rightIdx) - leftPct;

                const isReturn = msg.kind === 'return';
                const stroke = msg.blocked
                  ? 'var(--destructive)'
                  : msg.focal
                    ? 'rgb(245 158 11)'
                    : isReturn
                      ? 'var(--muted-foreground)'
                      : 'var(--foreground)';
                const numLabel = String(msg.index).padStart(2, '0');

                return (
                  <button
                    key={`${msg.stepId}-${msg.index}`}
                    type="button"
                    data-sequence-step={msg.stepId}
                    onClick={() =>
                      onSelectStep(`步骤 ${numLabel} · ${msg.label}`, [
                        `Case: ${activeCase.case_id} (${activeCase.title})`,
                        `Step ${numLabel}: ${msg.label}`,
                        `Ref: ${msg.defRef}`,
                        `Detail: ${msg.detail}`,
                        `Source: ${activeCase.source_path}`,
                      ])
                    }
                    className="block w-full rounded py-2 text-start transition-colors hover:bg-foreground/5"
                  >
                    <div
                      className="relative"
                      style={{ marginLeft: `${leftPct}%`, width: `${Math.max(widthPct, 16)}%` }}
                    >
                      <div className="flex items-center justify-center px-1.5 pb-1">
                        <span
                          className="inline-flex max-w-full items-center gap-1.5 rounded border bg-background px-2 py-0.5 text-xs"
                          style={{
                            borderColor: msg.focal || msg.blocked ? stroke : 'var(--border)',
                          }}
                        >
                          <span className="shrink-0 font-mono font-bold" style={{ color: stroke }}>
                            {numLabel}
                          </span>
                          <span className="truncate font-mono font-medium text-foreground">
                            {msg.label}
                          </span>
                        </span>
                      </div>

                      {!isSelf ? (
                        <div className="flex w-full items-center">
                          {goingRight ? (
                            <>
                              <span
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: stroke }}
                              />
                              <div
                                className="h-0 flex-1"
                                style={{
                                  borderTop: `${msg.focal || msg.blocked ? '2px' : '1.5px'} ${isReturn || msg.blocked ? 'dashed' : 'solid'} ${stroke}`,
                                }}
                              />
                              <svg
                                width="8"
                                height="8"
                                viewBox="0 0 10 10"
                                className="-ms-1 shrink-0"
                                style={{ color: stroke }}
                              >
                                <path d="M1 1.5L8.5 5L1 8.5Z" fill="currentColor" />
                              </svg>
                            </>
                          ) : (
                            <>
                              <svg
                                width="8"
                                height="8"
                                viewBox="0 0 10 10"
                                className="-me-1 shrink-0"
                                style={{ color: stroke }}
                              >
                                <path d="M9 1.5L1.5 5L9 8.5Z" fill="currentColor" />
                              </svg>
                              <div
                                className="h-0 flex-1"
                                style={{
                                  borderTop: `${msg.focal || msg.blocked ? '2px' : '1.5px'} ${isReturn || msg.blocked ? 'dashed' : 'solid'} ${stroke}`,
                                }}
                              />
                              <span
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: stroke }}
                              />
                            </>
                          )}
                        </div>
                      ) : null}

                      {msg.detail ? (
                        <div className="flex justify-center px-1.5 pt-1">
                          <span className="max-w-full truncate rounded bg-background/90 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
                            {msg.detail}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}

            {forbiddenGuardrails.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                {forbiddenGuardrails.map((g) => (
                  <span
                    key={g.ref}
                    data-sequence-forbidden={g.ref}
                    className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-destructive bg-background px-2.5 py-1 font-mono text-[0.6875rem] text-destructive"
                  >
                    FORBIDDEN · {g.ref}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer Lifeline Labels + Folded Auth Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[0.6875rem] text-muted-foreground">
          <span>点击任意时序箭头或参与者可引用到左侧对话</span>
          {foldedAuthCount > 0 ? (
            <span className="font-mono">已折叠 {foldedAuthCount} 条鉴权中间件查询</span>
          ) : null}
        </div>
      </div>
    </div>
  );
};
