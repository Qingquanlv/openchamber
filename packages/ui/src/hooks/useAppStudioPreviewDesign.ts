import React from 'react';
import {
  drawAnnotationStrokes,
  type AnnotationStroke,
} from '@/components/app-studio/preview/previewAnnotationCapture';
import { isRightToLeft } from '@/lib/i18n';

export function usePreviewViewportResize(options: {
  canvasHostRef: React.RefObject<HTMLDivElement | null>;
  frameBoxRef: React.RefObject<HTMLDivElement | null>;
  onWidthChange: (width: number) => void;
}) {
  const { canvasHostRef, frameBoxRef, onWidthChange } = options;
  const [resizingWidth, setResizingWidth] = React.useState(false);
  const resizeDragRef = React.useRef<{
    pointerId: number;
    edge: 'start' | 'end';
    startX: number;
    startWidth: number;
  } | null>(null);

  const handleResizePointerDown =
    (edge: 'start' | 'end') => (event: React.PointerEvent<HTMLDivElement>) => {
      const box = frameBoxRef.current;
      if (!box) return;
      event.preventDefault();
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        void 0;
      }
      resizeDragRef.current = {
        pointerId: event.pointerId,
        edge,
        startX: event.clientX,
        startWidth: box.getBoundingClientRect().width,
      };
      setResizingWidth(true);
    };

  const handleResizePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const rtlSign = isRightToLeft(event.currentTarget) ? -1 : 1;
    const edgeSign = drag.edge === 'end' ? 1 : -1;
    const deltaX = (event.clientX - drag.startX) * rtlSign * edgeSign;
    const maxWidth = canvasHostRef.current
      ? Math.max(360, Math.round(canvasHostRef.current.getBoundingClientRect().width - 16))
      : 1600;
    const nextWidth = Math.max(320, Math.min(maxWidth, Math.round(drag.startWidth + deltaX * 2)));
    onWidthChange(nextWidth);
  };

  const handleResizePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      void 0;
    }
    resizeDragRef.current = null;
    setResizingWidth(false);
  };

  return {
    resizingWidth,
    handleResizePointerDown,
    handleResizePointerMove,
    handleResizePointerEnd,
  };
}

export function useResetOnWorkspaceChange(
  workspaceKey: string,
  onReset: () => void,
): void {
  const prevKeyRef = React.useRef(workspaceKey);
  const onResetRef = React.useRef(onReset);
  onResetRef.current = onReset;

  React.useEffect(() => {
    if (prevKeyRef.current !== workspaceKey) {
      prevKeyRef.current = workspaceKey;
      onResetRef.current();
    }
  }, [workspaceKey]);
}

export function useObservedContainerSize(
  ref: React.RefObject<HTMLElement | null>,
): { width: number; height: number } {
  const [size, setSize] = React.useState({ width: 0, height: 0 });

  React.useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setSize((prev) =>
        prev.width === Math.round(rect.width) && prev.height === Math.round(rect.height)
          ? prev
          : { width: Math.round(rect.width), height: Math.round(rect.height) },
      );
    };
    measure();
    if (!globalThis.ResizeObserver) return;
    const observer = new globalThis.ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}

export function useCanvasAnnotationRenderer(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  strokes: readonly AnnotationStroke[],
  draftStroke: AnnotationStroke | null,
  width: number,
  height: number,
): void {
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(2, globalThis.window?.devicePixelRatio || 1);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const all = draftStroke ? [...strokes, draftStroke] : strokes;
    drawAnnotationStrokes(ctx, all);
  }, [canvasRef, draftStroke, height, strokes, width]);
}
