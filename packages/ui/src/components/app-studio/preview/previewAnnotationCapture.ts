import { z } from 'zod';
import { postMessageToPreviewFrame, resolvePreviewPeerOrigin } from '@/hooks/useAppStudioPreviewBridge';
import { afterDelay } from '@/lib/timing/afterDelay';
import { generateUuid } from '@/lib/uuid';

export type DrawTool = 'rect' | 'arrow' | 'pen';

export type AnnotationStroke =
  | { kind: 'rect'; color: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'arrow'; color: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'pen'; color: string; points: Array<{ x: number; y: number }> };

export interface TouchedPreviewElement {
  selector: string;
  tag: string;
  text: string;
}

export const ANNOTATION_COLORS: readonly string[] = [
  '#ef4444',
  '#3b82f6',
  '#f59e0b',
  '#10b981',
];

interface StrokeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function strokeBounds(stroke: AnnotationStroke): StrokeBounds {
  if (stroke.kind === 'pen') {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of stroke.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
    return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
  }
  const x = Math.min(stroke.x1, stroke.x2);
  const y = Math.min(stroke.y1, stroke.y2);
  return {
    x,
    y,
    width: Math.max(1, Math.abs(stroke.x2 - stroke.x1)),
    height: Math.max(1, Math.abs(stroke.y2 - stroke.y1)),
  };
}

export function drawAnnotationStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly AnnotationStroke[],
): void {
  strokes.forEach((stroke, index) => {
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.kind === 'rect') {
      const box = strokeBounds(stroke);
      ctx.globalAlpha = 0.12;
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 1;
      ctx.strokeRect(box.x, box.y, box.width, box.height);
    } else if (stroke.kind === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(stroke.x1, stroke.y1);
      ctx.lineTo(stroke.x2, stroke.y2);
      ctx.stroke();

      const angle = Math.atan2(stroke.y2 - stroke.y1, stroke.x2 - stroke.x1);
      const headLen = 12;
      ctx.beginPath();
      ctx.moveTo(stroke.x2, stroke.y2);
      ctx.lineTo(
        stroke.x2 - headLen * Math.cos(angle - Math.PI / 6),
        stroke.y2 - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.lineTo(
        stroke.x2 - headLen * Math.cos(angle + Math.PI / 6),
        stroke.y2 - headLen * Math.sin(angle + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fill();
    } else if (stroke.points.length > 1) {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    }

    const badgeOrigin =
      stroke.kind === 'pen'
        ? stroke.points[0] ?? { x: 12, y: 12 }
        : { x: Math.min(stroke.x1, stroke.x2), y: Math.min(stroke.y1, stroke.y2) };
    const bx = Math.max(10, badgeOrigin.x);
    const by = Math.max(10, badgeOrigin.y);
    ctx.beginPath();
    ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index + 1), bx, by + 0.5);

    ctx.restore();
  });
}

function quickSelectorFor(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `#${el.id}`;
  const rawClass = el.getAttribute('class') ?? '';
  const cls = rawClass.trim().split(/\s+/).filter(Boolean)[0] ?? '';
  return cls ? `${tag}.${cls}` : tag;
}

export function collectElementsUnderAnnotations(
  iframeDoc: Document | null,
  strokes: readonly AnnotationStroke[],
): TouchedPreviewElement[] {
  if (!iframeDoc?.elementFromPoint) return [];
  const seen = new Set<string>();
  const results: TouchedPreviewElement[] = [];

  for (const stroke of strokes) {
    const box = strokeBounds(stroke);
    const samplePoints: Array<[number, number]> =
      stroke.kind === 'arrow'
        ? [
            [stroke.x2, stroke.y2],
            [stroke.x1, stroke.y1],
          ]
        : [
            [box.x + box.width / 2, box.y + box.height / 2],
            [box.x + 4, box.y + 4],
            [box.x + box.width - 4, box.y + box.height - 4],
          ];

    for (const [px, py] of samplePoints) {
      const hit = iframeDoc.elementFromPoint(px, py);
      if (!hit || hit === iframeDoc.documentElement || hit === iframeDoc.body) continue;
      if (hit.closest('[data-oc-preview-overlay]')) continue;
      const selector = quickSelectorFor(hit);
      if (seen.has(selector)) continue;
      seen.add(selector);
      results.push({
        selector,
        tag: hit.tagName.toLowerCase(),
        text: (hit.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
      });
      if (results.length >= 8) return results;
    }
  }
  return results;
}

function renderWireframeBackdrop(
  ctx: CanvasRenderingContext2D,
  iframeDoc: Document | null,
  width: number,
  height: number,
  previewPath: string,
): void {
  const win = iframeDoc?.defaultView;
  const bodyBg =
    (iframeDoc?.body && win ? win.getComputedStyle(iframeDoc.body).backgroundColor : '') || '#f8fafc';
  ctx.fillStyle = bodyBg === 'rgba(0, 0, 0, 0)' ? '#ffffff' : bodyBg;
  ctx.fillRect(0, 0, width, height);

  if (iframeDoc?.body && win) {
    const candidates = iframeDoc.body.querySelectorAll(
      'header, nav, main, section, article, aside, footer, h1, h2, h3, button, a, img, input, form',
    );
    let drawn = 0;
    for (const el of Array.from(candidates)) {
      if (drawn >= 80) break;
      if (el.closest('[data-oc-preview-overlay]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4 || rect.bottom < 0 || rect.top > height) continue;
      const cs = win.getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const bg = cs.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
        ctx.fillStyle = bg;
        ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);

      const label = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (label && ['H1', 'H2', 'H3', 'BUTTON', 'A'].includes(el.tagName)) {
        ctx.fillStyle = cs.color || '#0f172a';
        ctx.font = `${Math.min(18, Math.max(11, parseInt(cs.fontSize || '13', 10)))}px sans-serif`;
        ctx.fillText(label, rect.left + 6, rect.top + Math.min(rect.height - 4, 18), Math.max(20, rect.width - 12));
      }
      drawn += 1;
    }
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(8, height - 28, Math.min(width - 16, 280), 20);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(`Preview ${previewPath || '/'} (${Math.round(width)}x${Math.round(height)})`, 14, height - 14);
}

function isCrossRealmElement(node: Node): node is Element {
  return node.nodeType === 1 && 'querySelectorAll' in node;
}

async function tryRenderForeignObjectBackdrop(
  ctx: CanvasRenderingContext2D,
  iframeDoc: Document,
  width: number,
  height: number,
): Promise<boolean> {
  const doc = globalThis.document;
  if (!doc || !globalThis.XMLSerializer || !globalThis.Image) return false;
  try {
    const clone = iframeDoc.documentElement.cloneNode(true);
    if (!isCrossRealmElement(clone)) return false;
    for (const node of Array.from(clone.querySelectorAll('script, [data-oc-preview-overlay]'))) {
      node.remove();
    }
    const xhtml = new globalThis.XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new globalThis.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('svg render failed'));
      el.src = svgUrl;
    });
    const scratch = doc.createElement('canvas');
    scratch.width = width;
    scratch.height = height;
    const scratchCtx = scratch.getContext?.('2d') ?? null;
    if (!scratchCtx) return false;
    scratchCtx.drawImage(img, 0, 0, width, height);
    scratchCtx.getImageData(0, 0, 1, 1);
    ctx.drawImage(scratch, 0, 0, width, height);
    return true;
  } catch {
    return false;
  }
}

export function buildAnnotationPromptText(options: {
  previewPath: string;
  viewportWidth: number;
  strokesCount: number;
  note: string;
  touchedElements: readonly TouchedPreviewElement[];
}): string {
  const { previewPath, viewportWidth, strokesCount, note, touchedElements } = options;
  const lines: string[] = [
    `请结合附带的预览画布圈选标注截图修改页面（路径：${previewPath || '/'}，视口宽度：${Math.round(viewportWidth)}px，共 ${strokesCount} 处标注）：`,
  ];
  if (note.trim()) {
    lines.push(`修改说明：${note.trim()}`);
  }
  if (touchedElements.length > 0) {
    lines.push('标注命中的页面元素：');
    touchedElements.forEach((item, idx) => {
      lines.push(
        `${idx + 1}. <${item.tag}> ${item.selector}${item.text ? ` — "${item.text}"` : ''}`,
      );
    });
  }
  return lines.join('\n');
}

const annotationSnapshotResultSchema = z.object({
  source: z.literal('oc-app-preview'),
  type: z.literal('annotation-snapshot-result'),
  payload: z.object({
    requestId: z.string(),
    bodyBg: z.string().default('#ffffff'),
    boxes: z
      .array(
        z.object({
          left: z.number(),
          top: z.number(),
          width: z.number(),
          height: z.number(),
          bg: z.string().default(''),
          color: z.string().default('#0f172a'),
          fontSize: z.number().default(13),
          tag: z.string().default('DIV'),
          label: z.string().default(''),
        }),
      )
      .default([]),
    touchedElements: z
      .array(
        z.object({
          selector: z.string(),
          tag: z.string(),
          text: z.string(),
        }),
      )
      .default([]),
  }),
});

type RemoteAnnotationSnapshot = z.infer<typeof annotationSnapshotResultSchema>['payload'];

function samplePointsForStrokes(strokes: readonly AnnotationStroke[]): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (const stroke of strokes) {
    const box = strokeBounds(stroke);
    if (stroke.kind === 'arrow') {
      points.push([stroke.x2, stroke.y2], [stroke.x1, stroke.y1]);
    } else {
      points.push(
        [box.x + box.width / 2, box.y + box.height / 2],
        [box.x + 4, box.y + 4],
        [box.x + box.width - 4, box.y + box.height - 4],
      );
    }
  }
  return points;
}

function requestIframeAnnotationSnapshot(
  iframe: HTMLIFrameElement | null,
  strokes: readonly AnnotationStroke[],
  width: number,
  height: number,
  targetOrigin?: string | null,
): Promise<RemoteAnnotationSnapshot | null> {
  const peer = iframe?.contentWindow;
  if (!peer) return Promise.resolve(null);
  const requestId = generateUuid();
  const points = samplePointsForStrokes(strokes);
  return new Promise<RemoteAnnotationSnapshot | null>((resolve) => {
    const finish = (result: RemoteAnnotationSnapshot | null) => {
      cancelTimeout();
      window.removeEventListener('message', onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== peer) return;
      const originMatches =
        targetOrigin === '*'
          ? event.origin === 'null' || event.origin === window.location.origin
          : event.origin === resolvePreviewPeerOrigin(targetOrigin);
      if (!originMatches) return;
      const parsed = annotationSnapshotResultSchema.safeParse(event.data);
      if (!parsed.success || parsed.data.payload.requestId !== requestId) return;
      finish(parsed.data.payload);
    };
    const cancelTimeout = afterDelay(1500, () => finish(null));
    window.addEventListener('message', onMessage);
    const posted = postMessageToPreviewFrame(
      iframe,
      {
        source: 'oc-app-preview-host',
        type: 'capture-annotation-snapshot',
        payload: { requestId, points, width, height },
      },
      targetOrigin,
    );
    if (!posted) finish(null);
  });
}

function renderRemoteWireframeBackdrop(
  ctx: CanvasRenderingContext2D,
  snapshot: RemoteAnnotationSnapshot,
  width: number,
  height: number,
  previewPath: string,
): void {
  const bodyBg = snapshot.bodyBg || '#f8fafc';
  ctx.fillStyle = bodyBg === 'rgba(0, 0, 0, 0)' ? '#ffffff' : bodyBg;
  ctx.fillRect(0, 0, width, height);

  for (const box of snapshot.boxes) {
    if (box.bg && box.bg !== 'rgba(0, 0, 0, 0)' && box.bg !== 'transparent') {
      ctx.fillStyle = box.bg;
      ctx.fillRect(box.left, box.top, box.width, box.height);
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(box.left, box.top, box.width, box.height);
    if (box.label && ['H1', 'H2', 'H3', 'BUTTON', 'A'].includes(box.tag)) {
      ctx.fillStyle = box.color || '#0f172a';
      ctx.font = `${Math.min(18, Math.max(11, box.fontSize))}px sans-serif`;
      ctx.fillText(box.label, box.left + 6, box.top + Math.min(box.height - 4, 18), Math.max(20, box.width - 12));
    }
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(8, height - 28, Math.min(width - 16, 280), 20);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(`Preview ${previewPath || '/'} (${Math.round(width)}x${Math.round(height)})`, 14, height - 14);
}

export async function captureAnnotatedPreview(options: {
  iframe: HTMLIFrameElement | null;
  strokes: readonly AnnotationStroke[];
  width: number;
  height: number;
  previewPath: string;
  note: string;
  targetOrigin?: string | null;
}): Promise<{
  file: File | null;
  touchedElements: TouchedPreviewElement[];
  promptText: string;
}> {
  const { iframe, strokes, width, height, previewPath, note, targetOrigin } = options;
  const safeW = Math.max(320, Math.round(width || 800));
  const safeH = Math.max(240, Math.round(height || 600));

  let iframeDoc: Document | null = null;
  try {
    iframeDoc = iframe?.contentDocument ?? null;
  } catch {
    iframeDoc = null;
  }

  let remoteSnapshot: RemoteAnnotationSnapshot | null = null;
  let touchedElements = collectElementsUnderAnnotations(iframeDoc, strokes);
  if (!iframeDoc) {
    remoteSnapshot = await requestIframeAnnotationSnapshot(iframe, strokes, safeW, safeH, targetOrigin);
    if (remoteSnapshot) {
      touchedElements = remoteSnapshot.touchedElements;
    }
  }
  const promptText = buildAnnotationPromptText({
    previewPath,
    viewportWidth: safeW,
    strokesCount: strokes.length,
    note,
    touchedElements,
  });

  let file: File | null = null;
  const doc = globalThis.document;
  if (doc) {
    const outCanvas = doc.createElement('canvas');
    outCanvas.width = safeW;
    outCanvas.height = safeH;
    const ctx = outCanvas.getContext?.('2d') ?? null;
    if (ctx) {
      let renderedLive = false;
      if (iframeDoc) {
        renderedLive = await tryRenderForeignObjectBackdrop(ctx, iframeDoc, safeW, safeH);
      }
      if (!renderedLive) {
        if (remoteSnapshot) {
          renderRemoteWireframeBackdrop(ctx, remoteSnapshot, safeW, safeH, previewPath);
        } else {
          renderWireframeBackdrop(ctx, iframeDoc, safeW, safeH, previewPath);
        }
      }
      drawAnnotationStrokes(ctx, strokes);

      const blob = await new Promise<Blob | null>((resolve) => {
        if (outCanvas.toBlob) {
          outCanvas.toBlob((result) => resolve(result), 'image/png');
        } else {
          resolve(null);
        }
      });
      if (blob) {
        file = new File([blob], `preview-annotation-${Date.now()}.png`, { type: 'image/png' });
      }
    }
  }

  return { file, touchedElements, promptText };
}
