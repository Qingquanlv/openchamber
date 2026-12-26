import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useStudioComponents } from '@/hooks/useAppStudioDataBackend';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import type { StudioComponentKind } from '@/lib/app-studio/apiSchemas';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { cn } from '@/lib/utils';
import { AppSettingsView } from './AppSettingsView';
import {
  COMPONENT_KIND_NAV_META,
  ComponentKindExplorerView,
} from './ComponentKindExplorerView';
import { DataBaselinesView } from './DataBaselinesView';
import { DatabaseGridAndErdView } from './DatabaseGridAndErdView';
import { KnowledgeBaseView } from './KnowledgeBaseView';
import { MockSandboxView } from './MockSandboxView';
import { OpenApiDocView } from './OpenApiDocView';

export type DataBackendSectionId =
  | 'openapi'
  | 'database'
  | 'component:http'
  | 'component:email'
  | 'component:mq'
  | 'component:redis'
  | 'component:storage'
  | 'baselines'
  | 'kb'
  | 'mock'
  | 'settings';

interface DataBackendPaneProps {
  initialSection?: DataBackendSectionId;
}

interface DataBackendNavItem {
  id: DataBackendSectionId;
  label: string;
  icon: IconName;
  count?: number;
}

const HEAD_NAV_ITEMS: ReadonlyArray<DataBackendNavItem> = [
  { id: 'openapi', label: 'OpenAPI 接口文档', icon: 'file-code' },
  { id: 'database', label: '数据库表 (Data)', icon: 'database-2' },
];

const TAIL_NAV_ITEMS: ReadonlyArray<DataBackendNavItem> = [
  { id: 'baselines', label: '数据基线 (Baselines)', icon: 'archive-stack' },
  { id: 'kb', label: '知识库 (KB)', icon: 'book-open' },
  { id: 'mock', label: 'Mock 沙盒', icon: 'shield-check' },
  { id: 'settings', label: '应用设置 (App Settings)', icon: 'settings-3' },
];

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

export const DataBackendPane: React.FC<DataBackendPaneProps> = ({
  initialSection = 'openapi',
}) => {
  const { isHostedStudio } = useHostCapabilities();
  const [activeSection, setActiveSection] = React.useState<DataBackendSectionId>(() =>
    isHostedStudio && initialSection === 'settings' ? 'openapi' : initialSection,
  );
  const { effectiveTargetDirectory, effectiveSliceId } = useEffectiveStudioScope();

  const componentsQuery = useStudioComponents({
    enabled: Boolean(effectiveTargetDirectory),
    targetDirectory: effectiveTargetDirectory,
    sliceId: effectiveSliceId,
  });

  const navItems = React.useMemo<DataBackendNavItem[]>(() => {
    const counts = componentsQuery.data?.counts;
    const dynamicItems: DataBackendNavItem[] = [];
    if (counts) {
      for (const meta of COMPONENT_KIND_NAV_META) {
        const count = counts[meta.kind] ?? 0;
        if (count > 0) {
          dynamicItems.push({
            id: `component:${meta.kind}`,
            label: meta.label,
            icon: meta.icon,
            count,
          });
        }
      }
    }
    const tailItems = isHostedStudio
      ? TAIL_NAV_ITEMS.filter((item) => item.id !== 'settings')
      : TAIL_NAV_ITEMS;
    return [...HEAD_NAV_ITEMS, ...dynamicItems, ...tailItems];
  }, [componentsQuery.data, isHostedStudio]);

  const effectiveSection: DataBackendSectionId =
    isHostedStudio && activeSection === 'settings' ? 'openapi' : activeSection;
  const activeComponentKind = parseComponentSectionKind(effectiveSection);

  React.useEffect(() => {
    if (!activeComponentKind) return;
    if (componentsQuery.status !== 'loaded') return;
    const count = componentsQuery.data?.counts[activeComponentKind] ?? 0;
    if (count === 0) {
      setActiveSection('openapi');
    }
  }, [activeComponentKind, componentsQuery.data, componentsQuery.status, effectiveTargetDirectory]);

  return (
    <div
      data-data-backend-pane="true"
      className="@container/data-backend flex h-full min-h-0 min-w-0 w-full overflow-hidden bg-background"
    >
      <div className="flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden @[720px]/data-backend:flex-row">
        <nav
          aria-label="其他配置子视图导航"
          data-data-backend-nav="true"
          role="tablist"
          aria-orientation="vertical"
          className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/60 bg-background px-2.5 py-1.5 @[720px]/data-backend:w-44 @[720px]/data-backend:flex-col @[720px]/data-backend:flex-nowrap @[720px]/data-backend:items-stretch @[720px]/data-backend:gap-0.5 @[720px]/data-backend:border-b-0 @[720px]/data-backend:border-e @[720px]/data-backend:p-2"
        >
          {navItems.map((item) => {
            const active = effectiveSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-data-backend-nav-item={item.id}
                onClick={() => setActiveSection(item.id)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-start text-xs transition-colors @[720px]/data-backend:gap-2',
                  active
                    ? 'bg-interactive-selection font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                )}
              >
                <Icon
                  name={item.icon}
                  className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
                />
                <span className="truncate @[720px]/data-backend:min-w-0 @[720px]/data-backend:flex-1">
                  {item.label}
                </span>
                {item.count !== undefined ? (
                  <span
                    data-data-backend-nav-count={item.id}
                    className="shrink-0 text-[0.625rem] text-muted-foreground tabular-nums"
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {!effectiveTargetDirectory ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
              <Icon name="database-2" className="size-7 text-muted-foreground/50" />
              <p className="text-xs">请先在左侧选择项目或需求工作区以加载其他配置视图。</p>
            </div>
          ) : effectiveSection === 'openapi' ? (
            <OpenApiDocView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          ) : effectiveSection === 'database' ? (
            <DatabaseGridAndErdView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          ) : activeComponentKind ? (
            <ComponentKindExplorerView
              kind={activeComponentKind}
              targetDirectory={effectiveTargetDirectory}
              sliceId={effectiveSliceId}
              status={componentsQuery.status}
              data={componentsQuery.data}
              error={componentsQuery.error}
              onRefresh={componentsQuery.refresh}
            />
          ) : effectiveSection === 'baselines' ? (
            <DataBaselinesView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          ) : effectiveSection === 'kb' ? (
            <KnowledgeBaseView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          ) : effectiveSection === 'mock' ? (
            <MockSandboxView targetDirectory={effectiveTargetDirectory} />
          ) : (
            <AppSettingsView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          )}
        </div>
      </div>
    </div>
  );
};
