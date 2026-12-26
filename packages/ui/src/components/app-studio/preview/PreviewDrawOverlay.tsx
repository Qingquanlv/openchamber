import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  useCanvasAnnotationRenderer,
  useObservedContainerSize,
} from '@/hooks/useAppStudioPreviewDesign';
import { cn } from '@/lib/utils';
import {
  ANNOTATION_COLORS,
  captureAnnotatedPreview,
  type AnnotationStroke,
  type DrawTool,
} from './previewAnnotationCapture';

interface PreviewDrawOverlayProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  previewPath: string;
  targetOrigin?: string | null;
  onAttachCapture: (payload: { file: File | null; promptText: string }) => Promise<void>;
  onClose: () => void;
}

const DRAW_TOOLS: ReadonlyArray<{ id: DrawTool; label: string }> = [
  { id: 'rect', label: '框选' },
  { id: 'arrow', label: '箭头' },
  { id: 'pen', label: '涂鸦' },
];

export const PreviewDrawOverlay: React.FC<PreviewDrawOverlayProps> = ({
  iframeRef,
  previewPath,
  targetOrigin,
  onAttachCapture,
  onClose,
}) => {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const size = useObservedContainerSize(containerRef);

  const [tool, setTool] = React.useState<DrawTool>('rect');
  const [color, setColor] = React.useState<string>(ANNOTATION_COLORS[0]);
  const [strokes, setStrokes] = React.useState<AnnotationStroke[]>([]);
  const [draftStroke, setDraftStroke] = React.useState<AnnotationStroke | null>(null);
  const draftStrokeRef = React.useRef<AnnotationStroke | null>(null);
  const [note, setNote] = React.useState('');
  const [capturing, setCapturing] = React.useState(false);

  useCanvasAnnotationRenderer(canvasRef, strokes, draftStroke, size.width, size.height);

  const toLocalPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      void 0;
    }
    const pt = toLocalPoint(event);
    const next: AnnotationStroke =
      tool === 'pen'
        ? { kind: 'pen', color, points: [pt] }
        : tool === 'arrow'
          ? { kind: 'arrow', color, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }
          : { kind: 'rect', color, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    draftStrokeRef.current = next;
    setDraftStroke(next);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = draftStrokeRef.current;
    if (!current) return;
    const pt = toLocalPoint(event);
    const next: AnnotationStroke =
      current.kind === 'pen'
        ? { ...current, points: [...current.points, pt] }
        : { ...current, x2: pt.x, y2: pt.y };
    draftStrokeRef.current = next;
    setDraftStroke(next);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = draftStrokeRef.current;
    if (!current) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      void 0;
    }
    const meaningful =
      current.kind === 'pen'
        ? current.points.length > 1
        : Math.hypot(current.x2 - current.x1, current.y2 - current.y1) > 4;
    if (meaningful) {
      setStrokes((prev) => [...prev, current]);
    }
    draftStrokeRef.current = null;
    setDraftStroke(null);
  };

  const handleCapture = async () => {
    if (strokes.length === 0 || capturing) return;
    setCapturing(true);
    try {
      const captured = await captureAnnotatedPreview({
        iframe: iframeRef.current,
        strokes,
        width: size.width || 800,
        height: size.height || 600,
        previewPath,
        note,
        targetOrigin,
      });
      await onAttachCapture({ file: captured.file, promptText: captured.promptText });
      onClose();
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div
      ref={containerRef}
      data-preview-draw-overlay="true"
      className="absolute inset-0 z-20 select-none"
    >
      <canvas
        ref={canvasRef}
        data-preview-draw-canvas="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="h-full w-full cursor-crosshair touch-none"
      />

      <div
        data-preview-draw-toolbar="true"
        className="oc-glass-popover oc-glass-floating absolute inset-x-3 bottom-3 z-30 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2"
      >
        <div className="flex items-center gap-1.5">
          <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
            {DRAW_TOOLS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-draw-tool={item.id}
                aria-pressed={tool === item.id}
                onClick={() => setTool(item.id)}
                className={cn(
                  'h-6 rounded px-2 text-xs font-medium transition-colors',
                  tool === item.id
                    ? 'oc-raised text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 ps-1">
            {ANNOTATION_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`标注颜色 ${hex}`}
                onClick={() => setColor(hex)}
                className={cn(
                  'size-4 rounded-full border transition-transform',
                  color === hex ? 'scale-110 border-foreground ring-1 ring-foreground/40' : 'border-border/70',
                )}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="撤销上一笔"
            data-draw-undo="true"
            disabled={strokes.length === 0}
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
            className="h-6 w-6"
          >
            <Icon name="arrow-go-back" className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="清空标注"
            data-draw-clear="true"
            disabled={strokes.length === 0}
            onClick={() => setStrokes([])}
            className="h-6 w-6"
          >
            <Icon name="delete-bin" className="size-3.5" />
          </Button>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <input
            type="text"
            aria-label="标注说明"
            data-draw-note-input="true"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="补充修改说明（可选）..."
            className="oc-raised oc-field h-7 min-w-[8rem] flex-1 rounded-md px-2 text-xs"
          />
          <Button
            type="button"
            size="sm"
            data-draw-attach-btn="true"
            disabled={strokes.length === 0 || capturing}
            onClick={() => void handleCapture()}
            className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="send-plane-2" className="size-3.5 shrink-0" />
            <span>{capturing ? '生成中...' : `截图附到对话 (${strokes.length})`}</span>
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="退出标注模式"
            onClick={onClose}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="close" className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
};
