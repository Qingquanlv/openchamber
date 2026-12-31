import React from 'react';
import { AppStudioChatCards } from '@/components/app-studio/chat-cards/AppStudioChatCards';
import { AppStudioNextStepSuggestions } from '@/components/app-studio/chat-cards/AppStudioNextStepSuggestions';
import {
  HostedComposer,
  type HostedComposerProps,
} from '@/components/app-studio/composer/HostedComposer';
import { AppStudioRequirementSwitcher } from '@/components/app-studio/sidebar/AppStudioHeaderControls';
import { RequirementTreeSidebar } from '@/components/app-studio/sidebar/RequirementTreeSidebar';
import { setComposerFocusForwarder } from '@/components/chat/composer/editor/dom';
import { Icon } from '@/components/icon/Icon';
import {
  AppStudioSyncHostContext,
  useActiveProjectLayoutMode,
  useAppStudioSync,
} from '@/hooks/useAppStudioSync';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { useBtwStore } from '@/stores/useBtwStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import {
  useScopedBlockingForms,
  useScopedBlockingPermissions,
  useSessionStatus,
} from '@/sync/sync-context';
import './app-studio-overrides.css';

const AppStudioSyncHost = React.memo(() => {
  useAppStudioSync({ enabled: true, hostManaged: true });
  return null;
});
AppStudioSyncHost.displayName = 'AppStudioSyncHost';

export const AppStudioLayoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AppStudioSyncHostContext.Provider value>
    <AppStudioSyncHost />
    {children}
  </AppStudioSyncHostContext.Provider>
);

export const AppStudioHeaderSlot: React.FC<{ visible?: boolean; className?: string }> = ({
  visible = true,
  className,
}) => {
  const { isAppStudioMode } = useActiveProjectLayoutMode();
  if (!visible || !isAppStudioMode || isVSCodeRuntime()) return null;
  return <AppStudioRequirementSwitcher className={className} />;
};

function SessionStudioCards() {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const directory = useSessionUIStore((state) => state.currentSessionDirectory);
  const status = useSessionStatus(sessionId ?? '', directory ?? undefined);
  return <AppStudioChatCards sessionBusy={status?.type === 'busy' || status?.type === 'retry'} />;
}

export const AppStudioChatCardsSlot: React.FC = () => {
  const { isAppStudioMode } = useActiveProjectLayoutMode();
  if (!isAppStudioMode) return null;
  return <SessionStudioCards />;
};

export const AppStudioComposerSuggestionsSlot: React.FC<{ sessionId: string | null }> = ({
  sessionId,
}) => {
  const { isAppStudioMode } = useActiveProjectLayoutMode();
  if (!isAppStudioMode) return null;
  return <AppStudioNextStepSuggestions sessionId={sessionId} />;
};

export const AppStudioHostedComposerSlot: React.FC<HostedComposerProps> = (props) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const permissions = useScopedBlockingPermissions(props.sessionId, props.directory);
  const forms = useScopedBlockingForms(props.sessionId, props.directory);
  const hasBtwPanel = useBtwStore((state) =>
    Boolean(props.sessionId && props.sessionId in state.byParent),
  );
  const suggestions =
    permissions.length > 0 || forms.length > 0 || hasBtwPanel ? null : props.suggestions;

  React.useEffect(() => {
    if (!props.active) return;
    setComposerFocusForwarder(() => {
      const textarea = containerRef.current?.querySelector<HTMLTextAreaElement>(
        '[data-studio-composer="true"] textarea[data-chat-input="true"]',
      );
      textarea?.focus();
    });
    return () => {
      setComposerFocusForwarder(null);
    };
  }, [props.active]);

  return (
    <div ref={containerRef} className="contents">
      <HostedComposer {...props} suggestions={suggestions} />
    </div>
  );
};

export const AppStudioEmptyWelcome: React.FC = () => {
  const { t } = useI18n();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div className="oc-tile mb-4 flex size-11 shrink-0 items-center justify-center rounded-2xl">
        <Icon name="sparkling-2" className="size-6 text-[var(--primary-text)]" />
      </div>
      <h2 className="typography-ui-header font-semibold text-foreground">{t('studio.start.changeTitle')}</h2>
      <p className="mt-2 max-w-60 text-balance typography-ui-label leading-relaxed text-muted-foreground">
        {t('studio.start.changeHint')}
      </p>
    </div>
  );
};

export { RequirementTreeSidebar as AppStudioSidebarSlot };
