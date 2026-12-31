import type { IconName } from '@/components/icon/icons';
import type { I18nKey } from '@/lib/i18n';
import type { ActiveStageTab } from './sidebar/projectRequirementModel';

export const STAGE_TABS: ReadonlyArray<{ id: ActiveStageTab; icon: IconName; labelKey: I18nKey }> = [
  { id: 'preview', icon: 'computer', labelKey: 'studio.stage.preview' },
  { id: 'spec', icon: 'node-tree', labelKey: 'studio.stage.spec' },
  { id: 'insights', icon: 'bar-chart', labelKey: 'studio.stage.insights' },
  { id: 'data-backend', icon: 'apps', labelKey: 'studio.stage.data' },
];
