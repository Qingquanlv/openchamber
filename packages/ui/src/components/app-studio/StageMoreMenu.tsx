import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { getAppDownloadUrl } from '@/lib/app-studio/studioHostApi';
import { useI18n } from '@/lib/i18n';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

interface StageMoreMenuProps {
  targetDirectory?: string | null;
}

export function StageMoreMenu({ targetDirectory }: StageMoreMenuProps) {
  const { t } = useI18n();
  const { studioAppId } = useHostCapabilities();
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const label = t('documentToolbar.moreActions');
  if (targetDirectory === undefined && !studioAppId) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-preview-more-trigger="true"
        aria-label={label}
        title={label}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover data-[popup-open]:bg-interactive-selection data-[popup-open]:text-foreground"
      >
        <Icon name="more" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        data-preview-more-menu="true"
        className="w-48"
      >
        {targetDirectory !== undefined && (
          <DropdownMenuItem
            data-stage-code-drawer-trigger="true"
            onSelect={() => openCodeDrawer({ mode: 'walkthrough', targetDirectory })}
          >
            <Icon name="git-branch" />
            {t('studio.preview.changes')}
          </DropdownMenuItem>
        )}
        {studioAppId && (
          <DropdownMenuItem
            data-stage-download-zip="true"
            onSelect={() => window.location.assign(getAppDownloadUrl(studioAppId))}
          >
            <Icon name="download" />
            {t('studio.preview.download')}
            <span className="ms-auto typography-meta text-muted-foreground" dir="ltr">.zip</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
