import React from 'react';
import { MobileStudioChatContext } from '../host/mobileStudio';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { usePreviewReadiness } from '@/hooks/useAppStudioPreviewBridge';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

interface PreviewFrameProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  src: string;
  mode: 'live' | 'draft' | 'inactive';
  resizing: boolean;
  onLoad: () => void;
  onRetry: () => void;
}

function PreviewLoading({ iframeRef, onRetry, origin }: Pick<PreviewFrameProps, 'iframeRef' | 'onRetry'> & {
  origin: string | null;
}) {
  const { t } = useI18n();
  const status = usePreviewReadiness(iframeRef, origin);
  if (status === 'ready') return null;
  if (status === 'slow') {
    return (
      <Button className="absolute end-3 top-3" variant="outline" size="sm" onClick={onRetry}>
        {t('contextPanel.preview.actions.retry')}
      </Button>
    );
  }
  return (
    <div role="status" data-preview-loading="" className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden />
      {t('common.loading')}
    </div>
  );
}

export function PreviewFrame({ iframeRef, src, mode, resizing, onLoad, onRetry }: PreviewFrameProps) {
  const { isHostedStudio } = useHostCapabilities();
  const { t } = useI18n();
  const mobile = React.useContext(MobileStudioChatContext);
  const [unregistered, setUnregistered] = React.useState(false);
  const origin = useAppStudioStageStore((state) => state.previewOrigin);
  return (
    <>
      <iframe
        key={mobile && src === 'about:blank' ? 'pending' : 'preview'}
        ref={iframeRef}
        title="App Studio Live Preview"
        data-app-preview-iframe="true"
        src={src}
        sandbox={mode === 'draft' ? 'allow-scripts allow-forms' : undefined}
        onLoad={(event) => {
          if (mobile) {
            setUnregistered(mode === 'live' && !!event.currentTarget.contentDocument?.querySelector('[data-preview-unregistered]'));
          }
          onLoad();
        }}
        className={cn('h-full w-full border-0 bg-background', resizing && 'pointer-events-none')}
      />
      {mobile && unregistered && mode === 'live' ? (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background px-6 text-center">
          <strong className="typography-ui-header">{t('studio.preview.notReady')}</strong>
          <p className="typography-meta text-muted-foreground">{t('studio.preview.waitHint')}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>{t('contextPanel.preview.actions.retry')}</Button>
        </div>
      ) : mode === 'live' && (isHostedStudio || origin) && (
        <PreviewLoading key={origin} origin={origin} iframeRef={iframeRef} onRetry={onRetry} />
      )}
    </>
  );
}
