import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { AppSettingsView } from './AppSettingsView';
import { DatabaseGridAndErdView } from './DatabaseGridAndErdView';
import { FeatureDiagramHubView } from './FeatureDiagramHubView';
import { OpenApiDocView } from './OpenApiDocView';

type DataBackendSectionId = 'openapi' | 'database' | 'diagrams' | 'settings';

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
  { id: 'diagrams', label: '组件图与流程图', icon: 'flow-chart' },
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
        className="flex w-52 shrink-0 flex-col gap-1 border-e border-border/80 bg-muted/20 p-2"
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
                'flex items-center gap-2 rounded-md border px-2.5 py-2 text-start text-xs font-medium transition-colors',
                active
                  ? 'border-primary/40 bg-primary/10 text-foreground shadow-2xs'
                  : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Icon
                name={item.icon}
                className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-h-0 flex-1 overflow-hidden">
        {!normalizedTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="database-2" className="size-8 text-primary/60" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载数据与后台视图。</p>
          </div>
        ) : activeSection === 'openapi' ? (
          <OpenApiDocView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'database' ? (
          <DatabaseGridAndErdView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : activeSection === 'diagrams' ? (
          <FeatureDiagramHubView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        ) : (
          <AppSettingsView targetDirectory={normalizedTargetDirectory} sliceId={activeSliceId} />
        )}
      </div>
    </div>
  );
};
