import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import type { PreviewPickedElementInspection } from '@/hooks/useAppStudioPreviewBridge';
import { cn } from '@/lib/utils';
import {
  canPatchTextDirectly,
  cssColorToHex,
  parsePxValue,
  type EditableStyleKey,
  type StagedVisualEdit,
} from './visualEditTypes';

interface PreviewVisualInspectorProps {
  inspection: PreviewPickedElementInspection;
  targetDirectory: string | null;
  currentEdit: StagedVisualEdit | null;
  stagedEdits: readonly StagedVisualEdit[];
  applyingDirect: boolean;
  statusMessage: { ok: boolean; text: string } | null;
  onSelectAncestor: (selector: string) => void;
  onStartInlineTextEdit: (selector: string) => void;
  onChangeText: (nextText: string) => void;
  onChangeStyle: (key: EditableStyleKey, value: string) => void;
  onOpenSourceFile?: (fileLine: string) => void;
  onApplyDirectToSource: () => void;
  onDispatchBatchToAi: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

const FONT_WEIGHTS: readonly string[] = ['400', '500', '600', '700'];
const TEXT_ALIGNS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'left', label: '左对齐' },
  { id: 'center', label: '居中' },
  { id: 'right', label: '右对齐' },
];

export const PreviewVisualInspector: React.FC<PreviewVisualInspectorProps> = ({
  inspection,
  targetDirectory,
  currentEdit,
  stagedEdits,
  applyingDirect,
  statusMessage,
  onSelectAncestor,
  onStartInlineTextEdit,
  onChangeText,
  onChangeStyle,
  onOpenSourceFile,
  onApplyDirectToSource,
  onDispatchBatchToAi,
  onResetAll,
  onClose,
}) => {
  const effectiveText = currentEdit?.nextText ?? inspection.text;
  const effectiveStyle = (key: EditableStyleKey) =>
    currentEdit?.nextStyles[key] ?? inspection.styles[key] ?? '';

  const textColorHex = cssColorToHex(effectiveStyle('color'), '#18181b');
  const bgColorHex = cssColorToHex(effectiveStyle('backgroundColor'), '#ffffff');
  const fontSizePx = parsePxValue(effectiveStyle('fontSize'), 14);
  const borderRadiusPx = parsePxValue(effectiveStyle('borderRadius'), 0);
  const [fontSizeDraft, setFontSizeDraft] = React.useState<string>(() => String(fontSizePx));
  const [radiusDraft, setRadiusDraft] = React.useState<string>(() => String(borderRadiusPx));
  const fontWeight = effectiveStyle('fontWeight') || '400';
  const textAlign = effectiveStyle('textAlign') || 'left';
  const paddingVal = effectiveStyle('padding');
  const marginVal = effectiveStyle('margin');

  const directPatchCount = stagedEdits.filter((edit) =>
    canPatchTextDirectly(edit, targetDirectory ?? undefined),
  ).length;
  const stagedCount = stagedEdits.length;

  return (
    <aside
      aria-label="可视化样式检查器"
      data-preview-visual-inspector="true"
      className="oc-glass-popover oc-glass-floating absolute inset-e-2 top-2 bottom-2 z-30 flex w-72 max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-xl"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-edge-muted px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="equalizer-2" className="size-3.5 shrink-0 text-primary" />
          <span className="truncate font-mono typography-ui-label font-semibold text-foreground">
            &lt;{inspection.tag}&gt;
          </span>
          {inspection.fileLine && onOpenSourceFile ? (
            <button
              type="button"
              data-inspector-open-source="true"
              onClick={() => onOpenSourceFile(inspection.fileLine!)}
              title={`在代码中打开 ${inspection.fileLine}`}
              className="truncate rounded bg-muted/70 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground hover:text-foreground"
            >
              {inspection.fileLine}
            </button>
          ) : null}
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="关闭样式检查器"
          onClick={onClose}
          className="h-6 w-6 shrink-0"
        >
          <Icon name="close" className="size-3.5" />
        </Button>
      </div>

      {inspection.ancestors.length > 0 ? (
        <div
          data-inspector-breadcrumbs="true"
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-edge-muted bg-muted/20 px-2.5 py-1.5"
        >
          {inspection.ancestors.map((crumb, index) => {
            const isCurrent = crumb.selector === inspection.selector;
            return (
              <React.Fragment key={`${crumb.selector}-${index}`}>
                {index > 0 ? (
                  <span className="typography-micro text-muted-foreground">›</span>
                ) : null}
                <button
                  type="button"
                  data-inspector-crumb={crumb.selector}
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => {
                    if (!isCurrent) onSelectAncestor(crumb.selector);
                  }}
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 font-mono typography-micro transition-colors',
                    isCurrent
                      ? 'bg-interactive-selection font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                  )}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      ) : null}

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {inspection.editableText ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="typography-micro font-medium text-muted-foreground">文案内容</span>
              <button
                type="button"
                data-inspector-inline-edit="true"
                onClick={() => onStartInlineTextEdit(inspection.selector)}
                className="inline-flex items-center gap-1 typography-micro text-primary hover:underline"
              >
                <Icon name="text" className="size-3" />
                <span>画布直改（或双击）</span>
              </button>
            </div>
            <textarea
              rows={2}
              aria-label="元素文案"
              data-inspector-text-input="true"
              value={effectiveText}
              onChange={(event) => onChangeText(event.target.value)}
              className="oc-raised oc-field w-full resize-none rounded-md px-2 py-1.5 text-xs text-foreground"
            />
          </div>
        ) : null}

        <div className="space-y-2">
          <div className="typography-micro font-medium text-muted-foreground">颜色与背景</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">文字颜色</span>
              <span className="oc-raised flex h-7 items-center gap-1.5 rounded-md px-1.5">
                <input
                  type="color"
                  aria-label="文字颜色"
                  data-inspector-color-input="true"
                  value={textColorHex}
                  onChange={(event) => onChangeStyle('color', event.target.value)}
                  className="h-4 w-4 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                />
                <span dir="ltr" className="truncate font-mono typography-micro text-foreground">
                  {textColorHex}
                </span>
              </span>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">背景颜色</span>
              <span className="oc-raised flex h-7 items-center gap-1.5 rounded-md px-1.5">
                <input
                  type="color"
                  aria-label="背景颜色"
                  data-inspector-bg-input="true"
                  value={bgColorHex}
                  onChange={(event) => onChangeStyle('backgroundColor', event.target.value)}
                  className="h-4 w-4 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                />
                <span dir="ltr" className="truncate font-mono typography-micro text-foreground">
                  {bgColorHex}
                </span>
              </span>
            </label>
          </div>
        </div>

        <div className="space-y-2 border-t border-edge-muted pt-2.5">
          <div className="typography-micro font-medium text-muted-foreground">字号与排版</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">字号 (px)</span>
              <input
                type="number"
                min={8}
                max={120}
                aria-label="字号"
                data-inspector-fontsize-input="true"
                value={fontSizeDraft}
                onChange={(event) => {
                  const raw = event.target.value;
                  setFontSizeDraft(raw);
                  const next = Number(raw);
                  if (raw.trim() !== '' && Number.isFinite(next) && next >= 8 && next <= 120) {
                    onChangeStyle('fontSize', `${Math.round(next)}px`);
                  }
                }}
                onBlur={() => setFontSizeDraft(String(fontSizePx))}
                className="oc-raised oc-field h-7 min-w-0 rounded-md px-2 font-mono text-xs"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">圆角 (px)</span>
              <input
                type="number"
                min={0}
                max={999}
                aria-label="圆角"
                data-inspector-radius-input="true"
                value={radiusDraft}
                onChange={(event) => {
                  const raw = event.target.value;
                  setRadiusDraft(raw);
                  const next = Number(raw);
                  if (raw.trim() !== '' && Number.isFinite(next) && next >= 0 && next <= 999) {
                    onChangeStyle('borderRadius', `${Math.round(next)}px`);
                  }
                }}
                onBlur={() => setRadiusDraft(String(borderRadiusPx))}
                className="oc-raised oc-field h-7 min-w-0 rounded-md px-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="typography-micro text-muted-foreground">字重</span>
            <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
              {FONT_WEIGHTS.map((weight) => (
                <button
                  key={weight}
                  type="button"
                  data-inspector-weight={weight}
                  onClick={() => onChangeStyle('fontWeight', weight)}
                  className={cn(
                    'h-6 rounded px-2 font-mono typography-micro transition-colors',
                    fontWeight === weight
                      ? 'oc-raised font-semibold text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {weight}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="typography-micro text-muted-foreground">对齐</span>
            <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
              {TEXT_ALIGNS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-inspector-align={opt.id}
                  onClick={() => onChangeStyle('textAlign', opt.id)}
                  className={cn(
                    'h-6 rounded px-2 typography-micro transition-colors',
                    textAlign === opt.id
                      ? 'oc-raised font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-edge-muted pt-2.5">
          <div className="typography-micro font-medium text-muted-foreground">间距（CSS 值）</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">内边距 padding</span>
              <input
                type="text"
                dir="ltr"
                aria-label="内边距"
                data-inspector-padding-input="true"
                value={paddingVal}
                placeholder="8px 16px"
                onChange={(event) => onChangeStyle('padding', event.target.value)}
                className="oc-raised oc-field h-7 min-w-0 rounded-md px-2 font-mono typography-micro"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="typography-micro text-muted-foreground">外边距 margin</span>
              <input
                type="text"
                dir="ltr"
                aria-label="外边距"
                data-inspector-margin-input="true"
                value={marginVal}
                placeholder="0px"
                onChange={(event) => onChangeStyle('margin', event.target.value)}
                className="oc-raised oc-field h-7 min-w-0 rounded-md px-2 font-mono typography-micro"
              />
            </label>
          </div>
        </div>
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-edge-muted bg-muted/15 p-2.5">
        {statusMessage ? (
          <p
            data-inspector-status="true"
            className={cn(
              'typography-micro leading-snug',
              statusMessage.ok ? 'text-[var(--status-success)]' : 'text-[var(--status-error-text)]',
            )}
          >
            {statusMessage.text}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-1.5">
          <span className="typography-micro text-muted-foreground">
            {stagedCount > 0 ? `已暂存 ${stagedCount} 个元素改动` : '调整后可即时预览'}
          </span>
          {stagedCount > 0 ? (
            <button
              type="button"
              data-inspector-reset="true"
              onClick={onResetAll}
              className="typography-micro text-muted-foreground hover:text-foreground"
            >
              撤销全部
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {directPatchCount > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-inspector-apply-direct="true"
              disabled={applyingDirect}
              onClick={onApplyDirectToSource}
              className="h-7 flex-1 gap-1 px-2 text-xs"
            >
              <Icon name="save-3" className="size-3.5 shrink-0" />
              <span>{applyingDirect ? '写入中...' : '直写源码'}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            data-inspector-apply-ai="true"
            disabled={stagedCount === 0}
            onClick={onDispatchBatchToAi}
            className="h-7 flex-1 gap-1 px-2 text-xs"
          >
            <Icon name="send-plane-2" className="size-3.5 shrink-0" />
            <span>批量发给 AI</span>
          </Button>
        </div>
      </div>
    </aside>
  );
};
