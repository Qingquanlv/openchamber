import { usePreviewSize } from '@/hooks/useAppStudioDesktop';
import React from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PreviewViewportMode } from '@/stores/appStudioStageHelpers';
import { HostedDesktop } from '../host/HostedDesktop';

interface ViewportProps {
  frame: React.RefObject<HTMLDivElement | null>;
  previewViewport: PreviewViewportMode;
  previewCustomWidth: number | null;
  resizingWidth: boolean;
  children: React.ReactNode;
}

export function PreviewViewport({ frame, previewViewport, previewCustomWidth, resizingWidth, children }: ViewportProps) {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const frameWidthStyle =
    previewViewport === 'custom' && previewCustomWidth
      ? { width: `${previewCustomWidth}px` }
      : undefined;

  return (
    <div
      ref={frame}
      data-preview-viewport-frame={previewViewport}
      style={frameWidthStyle}
      className={cn(
        'relative h-full max-w-full bg-background',
        !resizingWidth && 'transition-[width]',
        previewViewport === 'mobile' && 'w-[390px] border-x border-border shadow-xl',
        previewViewport === 'tablet' && 'w-[768px] border-x border-border shadow-xl',
        previewViewport === 'custom' && 'border-x border-border shadow-xl',
        previewViewport === 'desktop' && 'w-full',
      )}
    >
      {desktop && <span className="ds-preview-wait" role="status">{t('studio.desktop.slow')}</span>}
      {children}
    </div>
  );
}

export function PreviewSize({ frame }: { frame: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const { badge, size } = usePreviewSize(frame);
  return <span ref={badge} className="ds-preview-size" dir="ltr"
    title={size.full && `${t('studio.desktop.size')} · ${size.full}`}>{size.visible}</span>;
}
