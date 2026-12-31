import type { ActiveStageTab, RequirementRowNode } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { RequirementStatus } from './apiSchemas';

export type StudioPrimaryCta =
  | { kind: 'none' }
  | { kind: 'finalized'; archived: boolean }
  | { kind: 'approval' }
  | { kind: 'blocked'; deliveryGate: string }
  | { kind: 'finalize' }
  | { kind: 'running' }
  | { kind: 'deep-acceptance' }
  | { kind: 'generate-architecture' }
  | { kind: 'generate-code' };

const PRE_S0_LIFECYCLES = new Set([
  '',
  'uninitialized',
  'created',
  'draft',
  'intake',
  'clarifying',
  'prototype_draft',
  's0_draft',
  'awaiting_s0',
  'pending_s0',
]);

function isS0ConfirmedForCodegen(
  req: Pick<RequirementRowNode, 'lifecycle' | 'status'>,
): boolean {
  const lifecycle = req.lifecycle.trim().toLowerCase();
  if (PRE_S0_LIFECYCLES.has(lifecycle)) return false;
  if (req.status === 'clarifying') return false;
  return true;
}

function canOfferCodegenForServerCta(
  req: Pick<RequirementRowNode, 'lifecycle' | 'status'>,
): boolean {
  if (req.status !== 'clarifying') return true;
  return !PRE_S0_LIFECYCLES.has(req.lifecycle.trim().toLowerCase());
}

export interface DeriveStudioPrimaryCtaInput {
  activeChatScopeKind: 'global-chat' | 'requirement' | null;
  activeSliceId: string | null;
  activeTargetDir: string | null;
  activeRequirementStatus: RequirementStatus | null;
  activeReq: RequirementRowNode | null;
  activeStageTab: ActiveStageTab;
  buildStatus: string | undefined;
  isDeepAcceptanceRunning: boolean;
}

export function isStudioPreviewVerified(
  activeReq: Pick<RequirementRowNode, 'previewReady' | 'previewDirty'> | null | undefined,
  buildStatus: string | undefined,
): boolean {
  return Boolean(
    activeReq?.previewReady &&
      !activeReq.previewDirty &&
      (!buildStatus ||
        buildStatus === 'idle' ||
        buildStatus === 'preview_ready' ||
        buildStatus === 'awaiting_agent_stage'),
  );
}

export function deriveStudioPrimaryCta(input: DeriveStudioPrimaryCtaInput): StudioPrimaryCta {
  const {
    activeChatScopeKind,
    activeSliceId,
    activeTargetDir,
    activeRequirementStatus,
    activeReq,
    activeStageTab,
    buildStatus,
    isDeepAcceptanceRunning,
  } = input;

  if (activeChatScopeKind !== 'requirement' || !activeSliceId || !activeTargetDir) {
    return { kind: 'none' };
  }

  const isRequirementFinalized = Boolean(
    activeReq?.archived ||
      activeReq?.status === 'finalized' ||
      activeRequirementStatus === 'finalized',
  );
  if (isRequirementFinalized) {
    return { kind: 'finalized', archived: Boolean(activeReq?.archived) };
  }

  if (activeReq?.deliveryGate === 'approval') {
    return { kind: 'approval' };
  }
  if (activeReq?.deliveryGate === 'blocked') {
    return { kind: 'blocked', deliveryGate: activeReq.deliveryGate };
  }

  const isBuildingOrVerifying = isDeepAcceptanceRunning || buildStatus === 'building';
  const canFinalize =
    Boolean(activeReq) &&
    !isDeepAcceptanceRunning &&
    (!activeReq?.deliveryGate || activeReq.deliveryGate === 'ready') &&
    Boolean(activeReq?.deepAcceptancePassed) &&
    !activeReq?.previewDirty;
  if (canFinalize) {
    return { kind: 'finalize' };
  }

  if (isBuildingOrVerifying) {
    return { kind: 'running' };
  }

  if (Boolean(activeReq) && isStudioPreviewVerified(activeReq, buildStatus)) {
    return { kind: 'deep-acceptance' };
  }

  const serverCta = activeReq?.primaryCta?.trim();
  if (serverCta) {
    if (serverCta === 'none') return { kind: 'none' };
    if (serverCta === 'running') return { kind: 'running' };
    if (serverCta === 'finalize') return { kind: 'finalize' };
    if (serverCta === 'deep-acceptance') return { kind: 'deep-acceptance' };
    if (serverCta === 'generate-architecture') return { kind: 'generate-architecture' };
    if (serverCta === 'generate-code') {
      return activeReq && canOfferCodegenForServerCta(activeReq)
        ? { kind: 'generate-code' }
        : { kind: 'none' };
    }
  }

  if (!activeReq) {
    return { kind: 'none' };
  }

  if (activeStageTab === 'preview') {
    return { kind: 'generate-architecture' };
  }
  if (activeStageTab === 'spec' && isS0ConfirmedForCodegen(activeReq)) {
    return { kind: 'generate-code' };
  }

  return { kind: 'none' };
}
