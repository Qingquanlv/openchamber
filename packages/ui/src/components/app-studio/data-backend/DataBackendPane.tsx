import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  useClearDiagnosticsOnProjectChange,
  useEnsureStudioHealth,
  useStudioDatabaseStatus,
  useStudioReadOnly,
  useStudioTablesList,
} from '@/hooks/useAppMgmtQueries';
import { useStudioComponents } from '@/hooks/useAppStudioDataBackend';
import { useElementWidth } from '@/hooks/useAppStudioWorkspaceHooks';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import type { StudioComponentKind } from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  buildDiagnosticsScopeKey,
  EMPTY_RECORDED_REQUESTS,
  EMPTY_RUNTIME_ERRORS,
  useAppStudioDiagnosticsStore,
} from '@/stores/useAppStudioDiagnosticsStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { AppOverviewView } from './AppOverviewView';
import { AppSettingsView } from './AppSettingsView';
import { AppUsersView } from './AppUsersView';
import { BackendLogsView } from './BackendLogsView';
import {
  COMPONENT_KIND_NAV_META,
  ComponentKindExplorerView,
} from './ComponentKindExplorerView';
import { DataBackendNav, type DataBackendNavGroupDef, type DataBackendNavItemDef } from './DataBackendNav';
import type { DataBackendSectionId } from './dataBackendTypes';
import { DataBaselinesView } from './DataBaselinesView';
import { DatabaseGridAndErdView } from './DatabaseGridAndErdView';
import { EnvSecretsView } from './EnvSecretsView';
import { FrontendErrorsView } from './FrontendErrorsView';
import { KnowledgeBaseView } from './KnowledgeBaseView';
import { MockSandboxView } from './MockSandboxView';
import { OpenApiDocView } from './OpenApiDocView';
import { PermissionsMatrixView } from './PermissionsMatrixView';
import { RequestHistoryReplayView } from './RequestHistoryReplayView';
import { TestIdentitiesView } from './TestIdentitiesView';

export type { DataBackendSectionId } from './dataBackendTypes';

interface DataBackendPaneProps {
  initialSection?: DataBackendSectionId;
}

function parseComponentSectionKind(section: DataBackendSectionId): StudioComponentKind | null {
  switch (section) {
    case 'component:http':
      return 'http';
    case 'component:email':
      return 'email';
    case 'component:mq':
      return 'mq';
    case 'component:redis':
      return 'redis';
    case 'component:storage':
      return 'storage';
    default:
      return null;
  }
}

interface DataBackendPaneContentProps {
  targetDirectory: string | null;
  sliceId: string | null;
  activeSection: DataBackendSectionId;
  onSelectSection: (section: DataBackendSectionId) => void;
}

const DataBackendPaneContent: React.FC<DataBackendPaneContentProps> = ({
  targetDirectory,
  sliceId,
  activeSection,
  onSelectSection,
}) => {
  const { t } = useI18n();
  const [paneRef, paneWidth] = useElementWidth<HTMLDivElement>();
  const vertical = paneWidth === 0 || paneWidth >= 580;

  const [searchQuery, setSearchQuery] = React.useState('');
  const [tablesExpanded, setTablesExpanded] = React.useState(false);
  const [selectedTable, setSelectedTable] = React.useState<string | null>(null);
  const [usersMissingLive, setUsersMissingLive] = React.useState(false);

  const readOnly = useStudioReadOnly();
  const hasTarget = Boolean(targetDirectory);

  const componentsQuery = useStudioComponents({
    enabled: hasTarget,
    targetDirectory,
    sliceId,
  });
  const tablesQuery = useStudioTablesList({
    enabled: hasTarget,
    targetDirectory,
  });
  const dbStatusQuery = useStudioDatabaseStatus({
    enabled: hasTarget,
    targetDirectory,
  });

  const scopeKey = hasTarget ? buildDiagnosticsScopeKey(targetDirectory, sliceId) : '';
  const runtimeErrorCount = useAppStudioDiagnosticsStore(
    (state) => (scopeKey ? (state.runtimeErrorsByScope[scopeKey] ?? EMPTY_RUNTIME_ERRORS).length : 0),
  );
  const recordedRequestCount = useAppStudioDiagnosticsStore(
    (state) =>
      scopeKey ? (state.recordedRequestsByScope[scopeKey] ?? EMPTY_RECORDED_REQUESTS).length : 0,
  );

  const overviewItem = React.useMemo<DataBackendNavItemDef>(
    () => ({ id: 'overview', label: t('studio.appMgmt.nav.overview'), icon: 'server' }),
    [t],
  );

  const navGroups = React.useMemo<DataBackendNavGroupDef[]>(() => {
    const counts = componentsQuery.data?.counts;
    const componentItems: DataBackendNavItemDef[] = [];
    if (counts) {
      for (const meta of COMPONENT_KIND_NAV_META) {
        const count = counts[meta.kind] ?? 0;
        if (count > 0) {
          componentItems.push({
            id: `component:${meta.kind}`,
            label: meta.label,
            icon: meta.icon,
            count,
          });
        }
      }
    }

    const usersItems: DataBackendNavItemDef[] = [];
    if (!usersMissingLive) {
      usersItems.push({ id: 'users', label: t('studio.appMgmt.nav.users'), icon: 'group' });
    }
    usersItems.push({
      id: 'permissions',
      label: t('studio.appMgmt.nav.permissions'),
      icon: 'shield-keyhole',
    });

    return [
      { id: 'usersAccess', label: t('studio.appMgmt.group.users'), items: usersItems },
      {
        id: 'data',
        label: t('studio.appMgmt.group.dataOnly'),
        items: [{ id: 'database', label: t('studio.data.tables'), icon: 'database-2' }],
      },
      {
        id: 'apis',
        label: t('studio.appMgmt.group.apis'),
        items: [
          { id: 'openapi', label: t('studio.data.openapi'), icon: 'file-code' },
          ...componentItems,
        ],
      },
      {
        id: 'testing',
        label: t('studio.appMgmt.group.testing'),
        items: [
          { id: 'identities', label: t('studio.appMgmt.nav.identities'), icon: 'key' },
          { id: 'baselines', label: t('studio.data.baselines'), icon: 'archive-stack' },
          { id: 'mock', label: t('studio.data.mock'), icon: 'shield-check' },
        ],
      },
      {
        id: 'runtime',
        label: t('studio.appMgmt.group.diagnostics'),
        items: [
          {
            id: 'errors',
            label: t('studio.appMgmt.nav.errors'),
            icon: 'bug',
            count: runtimeErrorCount > 0 ? runtimeErrorCount : undefined,
          },
          { id: 'logs', label: t('studio.appMgmt.nav.logs'), icon: 'terminal-box' },
          {
            id: 'requests',
            label: t('studio.appMgmt.nav.requests'),
            icon: 'arrow-left-right',
            count: recordedRequestCount > 0 ? recordedRequestCount : undefined,
          },
        ],
      },
      {
        id: 'settings',
        label: t('studio.appMgmt.group.config'),
        items: [
          { id: 'kb', label: t('studio.data.knowledge'), icon: 'book-open' },
          { id: 'env', label: t('studio.appMgmt.nav.env'), icon: 'lock' },
          { id: 'settings', label: t('studio.data.settings'), icon: 'settings-3' },
        ],
      },
    ];
  }, [componentsQuery.data, recordedRequestCount, runtimeErrorCount, t, usersMissingLive]);

  const rawComponentKind = parseComponentSectionKind(activeSection);
  const missingComponent =
    rawComponentKind !== null &&
    componentsQuery.status === 'loaded' &&
    (componentsQuery.data?.counts[rawComponentKind] ?? 0) === 0;

  const effectiveSection: DataBackendSectionId =
    usersMissingLive && activeSection === 'users'
      ? 'overview'
      : missingComponent
        ? 'openapi'
        : activeSection;

  const activeComponentKind = parseComponentSectionKind(effectiveSection);

  const handleSelectTable = (tableName: string) => {
    setSelectedTable(tableName);
    onSelectSection('database');
  };

  const handleUsersNotFound = () => {
    setUsersMissingLive(true);
    if (activeSection === 'users') {
      onSelectSection('overview');
    }
  };

  const renderBody = () => {
    if (!targetDirectory) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
          <Icon name="database-2" className="size-7 text-muted-foreground" />
          <p className="typography-meta">{t('studio.appMgmt.selectWorkspace')}</p>
        </div>
      );
    }

    if (activeComponentKind) {
      return (
        <ComponentKindExplorerView
          kind={activeComponentKind}
          targetDirectory={targetDirectory}
          sliceId={sliceId}
          status={componentsQuery.status}
          data={componentsQuery.data}
          error={componentsQuery.error}
          onRefresh={componentsQuery.refresh}
        />
      );
    }

    switch (effectiveSection) {
      case 'overview':
        return (
          <AppOverviewView
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            showUsersLink={!usersMissingLive}
            onNavigate={onSelectSection}
          />
        );
      case 'users':
        return (
          <AppUsersView
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            onNotFound={handleUsersNotFound}
            onOpenIdentities={() => onSelectSection('identities')}
          />
        );
      case 'permissions':
        return <PermissionsMatrixView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'database':
        return (
          <DatabaseGridAndErdView
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            readOnly={readOnly}
            selectedTableOverride={selectedTable}
            onSelectTableChange={setSelectedTable}
            dbStatus={dbStatusQuery.data ?? null}
          />
        );
      case 'openapi':
        return <OpenApiDocView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'identities':
        return <TestIdentitiesView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'baselines':
        return (
          <DataBaselinesView
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            readOnly={readOnly}
          />
        );
      case 'mock':
        return <MockSandboxView targetDirectory={targetDirectory} />;
      case 'errors':
        return <FrontendErrorsView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'logs':
        return <BackendLogsView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'requests':
        return <RequestHistoryReplayView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'kb':
        return <KnowledgeBaseView targetDirectory={targetDirectory} sliceId={sliceId} />;
      case 'env':
        return <EnvSecretsView targetDirectory={targetDirectory} />;
      case 'settings':
        return (
          <AppSettingsView
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            onOpenEnv={() => onSelectSection('env')}
          />
        );
    }
  };

  return (
    <div
      ref={paneRef}
      data-data-backend-pane="true"
      className={cn(
        '@container/data-backend flex h-full min-h-0 w-full min-w-0 overflow-hidden bg-background',
        !vertical && 'flex-col',
      )}
    >
      <DataBackendNav
        vertical={vertical}
        paneWidth={paneWidth}
        label={t('studio.stage.data')}
        overviewItem={overviewItem}
        groups={navGroups}
        activeId={effectiveSection}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        tables={tablesQuery.tables}
        tablesExpanded={tablesExpanded}
        onToggleTablesExpanded={() => setTablesExpanded((prev) => !prev)}
        selectedTable={selectedTable}
        dbStatus={dbStatusQuery.data ?? null}
        onSelect={onSelectSection}
        onSelectTable={handleSelectTable}
      />
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{renderBody()}</div>
    </div>
  );
};

export const DataBackendPane: React.FC<DataBackendPaneProps> = ({
  initialSection = 'overview',
}) => {
  const [activeSection, setActiveSection] = React.useState<DataBackendSectionId>(initialSection);
  const { activeProjectPath, effectiveTargetDirectory, effectiveSliceId } =
    useEffectiveStudioScope();
  const normalizedTarget = effectiveTargetDirectory
    ? normalizeStudioDirectory(effectiveTargetDirectory) || effectiveTargetDirectory
    : null;
  const worktreesBucket = useAppStudioStore((state) =>
    activeProjectPath ? (state.requirementsByProject[activeProjectPath]?.worktrees_bucket ?? null) : null,
  );

  useEnsureStudioHealth(true);
  useClearDiagnosticsOnProjectChange(activeProjectPath, worktreesBucket);

  const contentKey = `${normalizedTarget || '__none__'}::${effectiveSliceId || ''}`;

  return (
    <DataBackendPaneContent
      key={contentKey}
      targetDirectory={normalizedTarget}
      sliceId={effectiveSliceId}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
    />
  );
};
