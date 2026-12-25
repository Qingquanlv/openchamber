import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useStudioComponents } from '@/hooks/useAppStudioDataBackend';
import type { StudioComponentKind } from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { AppSettingsView } from './AppSettingsView';
import {
  COMPONENT_KIND_NAV_META,
  ComponentKindExplorerView,
} from './ComponentKindExplorerView';
import { DataBaselinesView } from './DataBaselinesView';
import { DatabaseGridAndErdView } from './DatabaseGridAndErdView';
import { KnowledgeBaseView } from './KnowledgeBaseView';
import { MockSandboxView } from './MockSandboxView';
import { OpenApiDocView, type OpenApiModule } from './OpenApiDocView';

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

export type DataBackendTarget =
  | { section: 'openapi'; module: OpenApiModule }
  | { section: 'database'; table?: string };

interface DataBackendPaneProps {
  initialSection?: DataBackendSectionId | DataBackendTarget;
  fallbackDirectory?: string;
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
  fallbackDirectory,
}) => {
  const [selection, setActiveSection] = React.useState(initialSection);
  const target = typeof selection === 'string' ? undefined : selection;
  const activeSection = typeof selection === 'string' ? selection : selection.section;
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory) ?? fallbackDirectory;
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const normalizedTargetDirectory = activeTargetDirectory
    ? normalizeStudioDirectory(activeTargetDirectory) || activeTargetDirectory
    : null;

  const componentsQuery = useStudioComponents({
    enabled: Boolean(normalizedTargetDirectory),
    targetDirectory: normalizedTargetDirectory,
    sliceId: activeSliceId,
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
    return [...HEAD_NAV_ITEMS, ...dynamicItems, ...TAIL_NAV_ITEMS];
  }, [componentsQuery.data]);

  const activeComponentKind = parseComponentSectionKind(activeSection);

  React.useEffect(() => {
    if (!activeComponentKind) return;
    if (componentsQuery.status !== 'loaded') return;
    const count = componentsQuery.data?.counts[activeComponentKind] ?? 0;
    if (count === 0) {
      setActiveSection('openapi');
    }
  }, [activeComponentKind, componentsQuery.data, componentsQuery.status, normalizedTargetDirectory]);

  return (
    <div
      data-data-backend-pane="true"
      className="flex h-full min-h-0 w-full overflow-hidden bg-background"
    >
      <nav
        aria-label="其他配置子视图导航"
        data-data-backend-nav="true"
        role="tablist"
        aria-orientation="vertical"
        className="flex w-44 shrink-0 flex-col gap-0.5 border-e border-border/60 bg-background p-2"
      >
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-data-backend-nav-item={item.id}
              onClick={() => setActiveSection(item.id)}
              className={cn(
                'flex items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-xs transition-colors',
                active
                  ? 'bg-interactive-selection font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
              )}
            >
              <Icon
                name={item.icon}
                className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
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

      <div className="min-h-0 flex-1 overflow-hidden">
        {!normalizedTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="database-2" className="size-7 text-muted-foreground/50" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载其他配置视图。</p>
          </div>
        ) : activeSection === 'openapi' ? (
          <OpenApiDocView
            targetDirectory={normalizedTargetDirectory}
            sliceId={activeSliceId}
            initialModule={target?.section === 'openapi' ? target.module : undefined}
          />
        ) : activeSection === 'database' ? (
          <DatabaseGridAndErdView
            targetDirectory={normalizedTargetDirectory}
            sliceId={activeSliceId}
            initialTable={target?.section === 'database' ? target.table : undefined}
          />
        ) : activeComponentKind ? (
          <ComponentKindExplorerView
            kind={activeComponentKind}
            targetDirectory={normalizedTargetDirectory}
            sliceId={activeSliceId}
            status={componentsQuery.status}
            data={componentsQuery.data}
            error={componentsQuery.error}
            onRefresh={componentsQuery.refresh}
          />
        ) : activeSection === 'baselines' ? (
          <DataBaselinesView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'kb' ? (
          <KnowledgeBaseView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'mock' ? (
          <MockSandboxView targetDirectory={normalizedTargetDirectory} />
        ) : (
          <AppSettingsView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        )}
      </div>
    </div>
  );
};
