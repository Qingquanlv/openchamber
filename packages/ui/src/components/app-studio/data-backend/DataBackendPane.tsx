import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { AppSettingsView } from './AppSettingsView';
import { DataBaselinesView } from './DataBaselinesView';
import { DatabaseGridAndErdView } from './DatabaseGridAndErdView';
import { FeatureDiagramHubView } from './FeatureDiagramHubView';
import { KnowledgeBaseView } from './KnowledgeBaseView';
import { MockSandboxView } from './MockSandboxView';
import { OpenApiDocView } from './OpenApiDocView';

type DataBackendSectionId =
  | 'openapi'
  | 'database'
  | 'baselines'
  | 'diagrams'
  | 'kb'
  | 'mock'
  | 'settings';

interface DataBackendPaneProps {
  initialSection?: DataBackendSectionId;
}

const DATA_BACKEND_NAV_ITEMS: ReadonlyArray<{
  id: DataBackendSectionId;
  label: string;
  icon: IconName;
}> = [
  { id: 'openapi', label: 'OpenAPI 接口文档', icon: 'file-code' },
  { id: 'database', label: '数据库表 (Data)', icon: 'database-2' },
  { id: 'baselines', label: '数据基线 (Baselines)', icon: 'archive-stack' },
  { id: 'diagrams', label: '组件图与流程图', icon: 'flow-chart' },
  { id: 'kb', label: '知识库 (KB)', icon: 'book-open' },
  { id: 'mock', label: 'Mock 沙盒', icon: 'shield-check' },
  { id: 'settings', label: '应用设置 (App Settings)', icon: 'settings-3' },
];

export const DataBackendPane: React.FC<DataBackendPaneProps> = ({
  initialSection = 'openapi',
}) => {
  const [activeSection, setActiveSection] = React.useState<DataBackendSectionId>(initialSection);
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const normalizedTargetDirectory = activeTargetDirectory
    ? normalizeStudioDirectory(activeTargetDirectory) || activeTargetDirectory
    : null;

  return (
    <div
      data-data-backend-pane="true"
      className="flex h-full min-h-0 w-full overflow-hidden bg-background"
    >
      <nav
        aria-label="数据与后台子视图导航"
        data-data-backend-nav="true"
        role="tablist"
        aria-orientation="vertical"
        className="flex w-44 shrink-0 flex-col gap-0.5 border-e border-border/60 bg-background p-2"
      >
        {DATA_BACKEND_NAV_ITEMS.map((item) => {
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
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-h-0 flex-1 overflow-hidden">
        {!normalizedTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="database-2" className="size-7 text-muted-foreground/50" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载数据与后台视图。</p>
          </div>
        ) : activeSection === 'openapi' ? (
          <OpenApiDocView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'database' ? (
          <DatabaseGridAndErdView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'baselines' ? (
          <DataBaselinesView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'diagrams' ? (
          <FeatureDiagramHubView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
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
