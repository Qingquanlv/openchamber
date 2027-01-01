import React from 'react';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { AppStudioApiError } from '@/lib/app-studio/apiClient';
import { DiagnosisIncompleteError, RepairDispatchUnconfirmedError, type Review } from '@/stores/appStudioQualityAction';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { isQualityDigest } from '@/lib/app-studio/apiSchemas';
import type { ParsedRunInsights } from './useAppStudioRunInsights';

type ReviewFailure = 'diagnosisIncomplete' | 'dispatchUnknown' | 'decisionUnknown' | 'staleReport' | 'rejected';

function reviewFailure(cause: unknown): ReviewFailure {
  if (cause instanceof DiagnosisIncompleteError) return 'diagnosisIncomplete';
  if (cause instanceof RepairDispatchUnconfirmedError) return 'dispatchUnknown';
  if (!(cause instanceof AppStudioApiError) || ![409, 422].includes(cause.status)) return 'decisionUnknown';
  if (['run_closed', 'spec_tampered', 'stale_report'].includes(cause.code) ||
    /^(Stale |Release acknowledgement requires the exact |A human release acknowledgement is already )/.test(cause.message)) {
    return 'staleReport';
  }
  return 'rejected';
}

export function useAppStudioReportEvidence(workspace: string, data: ParsedRunInsights | null, refresh: () => void) {
  const submitQualityReview = useAppStudioStageStore((state) => state.submitQualityReview);
  const report = data?.qualityReport;
  const summary = data?.qualityReportSummary;
  const [owner, setOwner] = React.useState(() => ({ workspace, current: captureRuntimeInstance() }));
  if (owner.workspace !== workspace || !owner.current()) {
    setOwner({ workspace, current: captureRuntimeInstance() });
  }

  const [copy, setCopy] = React.useState<{
    owner: typeof owner;
    report: NonNullable<typeof report>;
    summary: NonNullable<typeof summary>;
  } | null>(null);
  if (copy && (copy.owner !== owner || (summary && summary.round_number > copy.summary.round_number))) {
    setCopy(null);
  } else if (report && summary && report.slice_id === data?.sliceId && report.round_number === summary.round_number &&
    summary.round_number > 0 && isQualityDigest(summary.report_sha256) && copy?.report !== report) {
    setCopy({ owner, report, summary });
  }

  type Outcome = 'pending' | 'recorded' | ReviewFailure;
  const [receipt, setReceipt] = React.useState<{
    owner: typeof owner;
    digest: string;
    round: number;
    approval: boolean;
    repair: boolean;
    outcome: Outcome;
    before?: typeof summary;
  } | null>(null);
  if (receipt && (receipt.owner !== owner || (summary && summary.round_number > receipt.round) ||
    (receipt.approval && summary?.approved && receipt.digest === summary.report_sha256))) {
    setReceipt(null);
  }
  const lock = React.useRef<typeof owner | null>(null);
  const active = React.useRef<typeof owner | null>(null);
  React.useLayoutEffect(() => {
    active.current = owner;
    return () => { active.current = null; };
  }, [owner]);

  const submit = async (input: Review) => {
    if (lock.current === owner || active.current !== owner || !owner.current()) return;
    lock.current = owner;
    const request = { owner, digest: input.digest, round: input.round, approval: 'reason' in input,
      repair: 'decisions' in input && input.decisions.some((item) => item.decision === 'fix_now') };
    setReceipt({ ...request, outcome: 'pending' });
    let outcome: Outcome = 'recorded';
    try {
      await submitQualityReview(input);
    } catch (cause) {
      outcome = reviewFailure(cause);
    } finally {
      if (lock.current === owner) lock.current = null;
    }
    if (active.current !== owner || !owner.current()) return;
    setReceipt((last) => last?.owner === owner
      ? { ...request, outcome, before: outcome === 'rejected' ? summary : undefined }
      : last);
    refresh();
  };

  const held = !report ? copy : null;
  const matches = receipt && (receipt.digest === summary?.report_sha256 || held ||
    receipt.outcome === 'pending' || receipt.outcome === 'dispatchUnknown');
  const outcome = matches ? receipt.outcome : null;
  return {
    report: report ?? copy?.report ?? null,
    summary: held ? held.summary : summary,
    held: Boolean(held),
    checking: outcome === 'pending' && receipt?.repair,
    frozen: outcome !== null && outcome !== 'diagnosisIncomplete' && (outcome !== 'rejected' || receipt?.before === summary),
    warning: outcome === 'recorded' || outcome === 'pending' ? null : outcome,
    submit,
  };
}
