import React from 'react';
import { StudioSections } from '../StudioSections';
import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useStudioComponents } from '@/hooks/useAppStudioDataBackend';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import type { StudioComponentKind } from '@/lib/app-studio/apiSchemas';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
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
  const { t } = useI18n();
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
    const items: DataBackendNavItem[] = [
      { id: 'openapi', label: t('studio.data.openapi'), icon: 'file-code' },
      { id: 'database', label: t('studio.data.tables'), icon: 'database-2' },
      ...dynamicItems,
      { id: 'baselines', label: t('studio.data.baselines'), icon: 'archive-stack' },
      { id: 'kb', label: t('studio.data.knowledge'), icon: 'book-open' },
      { id: 'mock', label: t('studio.data.mock'), icon: 'shield-check' },
    ];
    if (!isHostedStudio) {
      items.push({ id: 'settings', label: t('studio.data.settings'), icon: 'settings-3' });
    }
    return items;
  }, [componentsQuery.data, isHostedStudio, t]);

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
    <StudioSections
      kind="data-backend"
      label={t('studio.stage.data')}
      items={navItems}
      activeId={effectiveSection}
      onSelect={setActiveSection}
    >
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
    </StudioSections>
  );
};
