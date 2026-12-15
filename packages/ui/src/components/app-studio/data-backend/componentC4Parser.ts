export type C4ChangeTag = 'existing' | 'added' | 'modified' | 'deprecated';

export interface ComponentC4Node {
  id: string;
  ident: string;
  parentId: string | null;
  kind: 'actor' | 'system' | 'container' | 'datastore' | 'component';
  title: string;
  change: C4ChangeTag;
  fdaId: string | null;
  source: string | null;
  changeSummary: string | null;
}

interface ComponentC4Edge {
  id: string;
  source: string;
  target: string;
  label: string;
  change: C4ChangeTag;
}

export interface ComponentC4GroupBox {
  id: string;
  title: string;
  kind: 'system' | 'container';
  change: C4ChangeTag;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComponentC4PositionedNode extends ComponentC4Node {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComponentC4Layout {
  title: string;
  width: number;
  height: number;
  groups: ComponentC4GroupBox[];
  nodes: ComponentC4PositionedNode[];
  edges: Array<
    ComponentC4Edge & {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  >;
}

const CHANGE_TAG_MAP = new Map<string, C4ChangeTag>([
  ['existing', 'existing'],
  ['added', 'added'],
  ['modified', 'modified'],
  ['deprecated', 'deprecated'],
]);

function extractChangeTag(text: string): C4ChangeTag {
  const match = /#(existing|added|modified|deprecated)\b/.exec(text);
  return (match?.[1] ? CHANGE_TAG_MAP.get(match[1]) : undefined) ?? 'existing';
}

function unquoteString(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }
  return trimmed;
}

function countBraceDelta(line: string): number {
  let inQuotes = false;
  let quoteChar = '';
  let delta = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quoteChar) {
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuotes = true;
      quoteChar = ch;
    } else if (ch === '{') {
      delta += 1;
    } else if (ch === '}') {
      delta -= 1;
    }
  }
  return delta;
}

function normalizeKind(rawKind: string): ComponentC4Node['kind'] {
  if (rawKind === 'actor') return 'actor';
  if (rawKind === 'system') return 'system';
  if (rawKind === 'container') return 'container';
  if (rawKind === 'datastore') return 'datastore';
  return 'component';
}

interface ParsedComponentC4Dsl {
  title: string;
  nodes: ComponentC4Node[];
  edges: ComponentC4Edge[];
  includedRefs: string[];
}

function parseComponentC4Dsl(dsl: string): ParsedComponentC4Dsl {
  const nodes: ComponentC4Node[] = [];
  const nodeById = new Map<string, ComponentC4Node>();
  const edges: ComponentC4Edge[] = [];
  const includedRefs: string[] = [];
  let viewTitle = 'Component View';

  type BlockFrame =
    | { kind: 'root' }
    | { kind: 'model' }
    | { kind: 'element'; nodeId: string }
    | { kind: 'metadata'; nodeId: string }
    | { kind: 'views' }
    | { kind: 'component-view' }
    | { kind: 'other' };

  const stack: BlockFrame[] = [{ kind: 'root' }];
  const lines = dsl.split(/\r?\n/);

  const currentElementScope = (): string[] =>
    stack
      .filter((frame): frame is { kind: 'element'; nodeId: string } => frame.kind === 'element')
      .map((frame) => frame.nodeId);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const top = stack[stack.length - 1] ?? { kind: 'root' };
    const delta = countBraceDelta(line);

    if (top.kind === 'root' && /^model\s*\{/.test(line)) {
      stack.push({ kind: 'model' });
      continue;
    }
    if (top.kind === 'root' && /^views\s*\{/.test(line)) {
      stack.push({ kind: 'views' });
      continue;
    }
    if (top.kind === 'views') {
      if (/^view\s+component\b/.test(line) && delta > 0) {
        stack.push({ kind: 'component-view' });
        continue;
      }
      if (delta > 0) {
        for (let i = 0; i < delta; i += 1) stack.push({ kind: 'other' });
        continue;
      }
    }

    if (top.kind === 'component-view') {
      const titleMatch = /^title\s+("(?:\\.|[^"])*"|'(?:\\.|[^'])*')/.exec(line);
      if (titleMatch) {
        viewTitle = unquoteString(titleMatch[1]);
      } else {
        const includeMatch = /^include\s+([A-Za-z0-9_.*-]+)/.exec(line);
        if (includeMatch && includeMatch[1] !== '*') {
          includedRefs.push(includeMatch[1]);
        }
      }
      if (delta > 0) {
        for (let i = 0; i < delta; i += 1) stack.push({ kind: 'other' });
      } else if (delta < 0) {
        for (let i = 0; i < Math.abs(delta); i += 1) stack.pop();
      }
      continue;
    }

    if (top.kind === 'metadata') {
      const targetNode = nodeById.get(top.nodeId);
      if (targetNode) {
        const metaMatch = /^([A-Za-z0-9_]+)\s+("(?:\\.|[^"])*"|'(?:\\.|[^'])*')/.exec(line);
        if (metaMatch) {
          const metaKey = metaMatch[1];
          const metaVal = unquoteString(metaMatch[2]);
          if (metaKey === 'fda_id') targetNode.fdaId = metaVal;
          else if (metaKey === 'source') targetNode.source = metaVal;
          else if (metaKey === 'change_summary') targetNode.changeSummary = metaVal;
        }
      }
      if (delta < 0) {
        for (let i = 0; i < Math.abs(delta); i += 1) stack.pop();
      }
      continue;
    }

    if (top.kind === 'model' || top.kind === 'element') {
      const edgeMatch =
        /^([A-Za-z0-9_.]+)\s*->\s*([A-Za-z0-9_.]+)\s+("(?:\\.|[^"])*"|'(?:\\.|[^'])*')(.*)$/.exec(
          line,
        );
      if (edgeMatch) {
        const source = edgeMatch[1];
        const target = edgeMatch[2];
        const label = unquoteString(edgeMatch[3]);
        const change = extractChangeTag(edgeMatch[4]);
        edges.push({
          id: `${source}->${target}`,
          source,
          target,
          label,
          change,
        });
        if (delta > 0) {
          for (let i = 0; i < delta; i += 1) stack.push({ kind: 'other' });
        } else if (delta < 0) {
          for (let i = 0; i < Math.abs(delta); i += 1) stack.pop();
        }
        continue;
      }

      if (top.kind === 'element' && /^metadata\s*\{/.test(line)) {
        if (delta > 0) {
          stack.push({ kind: 'metadata', nodeId: top.nodeId });
        }
        continue;
      }

      const declMatch =
        /^([A-Za-z0-9_]+)\s*=\s*(actor|system|container|datastore|component)\s+("(?:\\.|[^"])*"|'(?:\\.|[^'])*')(.*)$/.exec(
          line,
        );
      if (declMatch) {
        const ident = declMatch[1];
        const kind = normalizeKind(declMatch[2]);
        const title = unquoteString(declMatch[3]);
        const remainder = declMatch[4];
        const scope = currentElementScope();
        const parentId = scope.length > 0 ? scope[scope.length - 1] : null;
        const id = parentId ? `${parentId}.${ident}` : ident;
        const node: ComponentC4Node = {
          id,
          ident,
          parentId,
          kind,
          title,
          change: extractChangeTag(remainder),
          fdaId: null,
          source: null,
          changeSummary: null,
        };
        nodes.push(node);
        nodeById.set(id, node);
        if (delta > 0) {
          stack.push({ kind: 'element', nodeId: id });
        }
        continue;
      }
    }

    if (delta > 0) {
      for (let i = 0; i < delta; i += 1) stack.push({ kind: 'other' });
    } else if (delta < 0) {
      for (let i = 0; i < Math.abs(delta); i += 1) {
        if (stack.length > 1) stack.pop();
      }
    }
  }

  return {
    title: viewTitle,
    nodes,
    edges,
    includedRefs,
  };
}

function resolveNodeLayer(node: ComponentC4Node, byId: Map<string, ComponentC4Node>): number {
  if (node.kind === 'actor') return 0;
  if (node.kind === 'datastore') return 2;
  if (node.kind === 'system') return 2;
  if (node.fdaId?.startsWith('frontend:') || node.ident === 'web' || node.ident.startsWith('frontend')) {
    return 0;
  }
  const parent = node.parentId ? byId.get(node.parentId) : undefined;
  const parentIdent = parent?.ident ?? '';
  if (
    node.fdaId?.startsWith('ui-route:') ||
    parentIdent === 'web' ||
    parentIdent.startsWith('frontend') ||
    parent?.fdaId?.startsWith('frontend:')
  ) {
    return 0;
  }
  if (node.kind === 'component' || node.kind === 'container') {
    return 1;
  }
  return 1;
}

export function buildComponentC4Layout(dsl: string): ComponentC4Layout {
  const parsed = parseComponentC4Dsl(dsl);
  const byId = new Map(parsed.nodes.map((node) => [node.id, node]));

  const includeSet = new Set(parsed.includedRefs);
  const candidateNodes =
    includeSet.size > 0
      ? parsed.nodes.filter((node) => includeSet.has(node.id))
      : parsed.nodes;
  const candidateSet = new Set(candidateNodes.map((node) => node.id));

  const hasVisibleDescendantSet = new Set<string>();
  for (const node of candidateNodes) {
    let cursor = node.parentId;
    while (cursor) {
      if (candidateSet.has(cursor)) {
        hasVisibleDescendantSet.add(cursor);
      }
      cursor = byId.get(cursor)?.parentId ?? null;
    }
  }

  const visibleNodes = candidateNodes.filter((node) => {
    if ((node.kind === 'container' || node.kind === 'system') && hasVisibleDescendantSet.has(node.id)) {
      return false;
    }
    return true;
  });

  const visibleNodeSet = new Set<string>(visibleNodes.map((n) => n.id));

  const layers: ComponentC4Node[][] = [[], [], []];
  for (const node of visibleNodes) {
    const layer = resolveNodeLayer(node, byId);
    layers[layer].push(node);
  }

  for (const layerItems of layers) {
    const groupOrder = new Map<string, number>();
    layerItems.forEach((node, idx) => {
      const groupKey = node.parentId ?? '';
      if (!groupOrder.has(groupKey)) groupOrder.set(groupKey, idx);
    });
    layerItems.sort((a, b) => {
      const orderA = groupOrder.get(a.parentId ?? '') ?? 0;
      const orderB = groupOrder.get(b.parentId ?? '') ?? 0;
      return orderA - orderB;
    });
  }

  const NODE_W = 210;
  const NODE_H = 66;
  const ROW_GAP = 22;
  const GROUP_SWITCH_GAP = 46;
  const COL_GAP = 86;
  const PAD_X = 32;
  const PAD_Y = 44;

  const nonEmptyLayers = layers
    .map((items, idx) => ({ idx, items }))
    .filter((entry) => entry.items.length > 0);

  const positionedNodes: ComponentC4PositionedNode[] = [];
  const positionedById = new Map<string, ComponentC4PositionedNode>();

  let maxBottom = 220;
  nonEmptyLayers.forEach((layerEntry, colIndex) => {
    const x = PAD_X + colIndex * (NODE_W + COL_GAP);
    let currentY = PAD_Y;
    layerEntry.items.forEach((node, rowIdx) => {
      if (rowIdx > 0) {
        const prevNode = layerEntry.items[rowIdx - 1];
        const sameParent = prevNode && prevNode.parentId === node.parentId;
        currentY += NODE_H + (sameParent ? ROW_GAP : GROUP_SWITCH_GAP);
      }
      const placed: ComponentC4PositionedNode = {
        ...node,
        x,
        y: currentY,
        width: NODE_W,
        height: NODE_H,
      };
      positionedNodes.push(placed);
      positionedById.set(node.id, placed);
      maxBottom = Math.max(maxBottom, currentY + NODE_H + PAD_Y);
    });
  });

  const groups: ComponentC4GroupBox[] = [];
  const groupById = new Map<string, ComponentC4GroupBox>();
  for (const node of parsed.nodes) {
    if (node.kind !== 'container' || visibleNodeSet.has(node.id)) continue;
    const childPositions = positionedNodes.filter((child) => child.parentId === node.id);
    if (childPositions.length === 0) continue;
    const minX = Math.min(...childPositions.map((c) => c.x)) - 14;
    const minY = Math.min(...childPositions.map((c) => c.y)) - 26;
    const maxX = Math.max(...childPositions.map((c) => c.x + c.width)) + 14;
    const maxY = Math.max(...childPositions.map((c) => c.y + c.height)) + 14;
    const box: ComponentC4GroupBox = {
      id: node.id,
      title: node.title,
      kind: 'container',
      change: node.change,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
    groups.push(box);
    groupById.set(node.id, box);
    maxBottom = Math.max(maxBottom, maxY + 24);
  }

  const edges = parsed.edges.flatMap((edge) => {
    const src = positionedById.get(edge.source) ?? groupById.get(edge.source);
    const dst = positionedById.get(edge.target) ?? groupById.get(edge.target);
    if (!src || !dst) return [];
    const srcRight = src.x <= dst.x;
    const x1 = srcRight ? src.x + src.width : src.x;
    const y1 = src.y + src.height / 2;
    const x2 = srcRight ? dst.x : dst.x + dst.width;
    const y2 = dst.y + dst.height / 2;
    return [{ ...edge, x1, y1, x2, y2 }];
  });

  const width = Math.max(
    640,
    PAD_X * 2 + nonEmptyLayers.length * NODE_W + Math.max(nonEmptyLayers.length - 1, 0) * COL_GAP,
  );

  return {
    title: parsed.title,
    width,
    height: maxBottom,
    groups,
    nodes: positionedNodes,
    edges,
  };
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const ALLOWED_SVG_TAGS = new Map<string, string>([
  ['svg', 'svg'],
  ['defs', 'defs'],
  ['pattern', 'pattern'],
  ['marker', 'marker'],
  ['g', 'g'],
  ['rect', 'rect'],
  ['line', 'line'],
  ['path', 'path'],
  ['text', 'text'],
  ['tspan', 'tspan'],
  ['circle', 'circle'],
  ['ellipse', 'ellipse'],
  ['polygon', 'polygon'],
  ['polyline', 'polyline'],
  ['title', 'title'],
  ['desc', 'desc'],
  ['a', 'a'],
]);

const TEXT_ONLY_SVG_TAGS = new Set<string>(['title', 'desc']);

const ALLOWED_SVG_ATTRS = new Map<string, string>([
  ['viewbox', 'viewBox'],
  ['width', 'width'],
  ['height', 'height'],
  ['x', 'x'],
  ['y', 'y'],
  ['x1', 'x1'],
  ['y1', 'y1'],
  ['x2', 'x2'],
  ['y2', 'y2'],
  ['dx', 'dx'],
  ['dy', 'dy'],
  ['cx', 'cx'],
  ['cy', 'cy'],
  ['r', 'r'],
  ['rx', 'rx'],
  ['ry', 'ry'],
  ['d', 'd'],
  ['points', 'points'],
  ['transform', 'transform'],
  ['id', 'id'],
  ['class', 'class'],
  ['role', 'role'],
  ['aria-label', 'aria-label'],
  ['aria-hidden', 'aria-hidden'],
  ['patternunits', 'patternUnits'],
  ['markerwidth', 'markerWidth'],
  ['markerheight', 'markerHeight'],
  ['refx', 'refX'],
  ['refy', 'refY'],
  ['orient', 'orient'],
  ['markerunits', 'markerUnits'],
  ['fill', 'fill'],
  ['fill-opacity', 'fill-opacity'],
  ['fill-rule', 'fill-rule'],
  ['stroke', 'stroke'],
  ['stroke-opacity', 'stroke-opacity'],
  ['stroke-width', 'stroke-width'],
  ['stroke-dasharray', 'stroke-dasharray'],
  ['stroke-dashoffset', 'stroke-dashoffset'],
  ['stroke-linecap', 'stroke-linecap'],
  ['stroke-linejoin', 'stroke-linejoin'],
  ['opacity', 'opacity'],
  ['clip-rule', 'clip-rule'],
  ['marker-end', 'marker-end'],
  ['marker-start', 'marker-start'],
  ['marker-mid', 'marker-mid'],
  ['font-family', 'font-family'],
  ['font-size', 'font-size'],
  ['font-weight', 'font-weight'],
  ['font-style', 'font-style'],
  ['text-anchor', 'text-anchor'],
  ['dominant-baseline', 'dominant-baseline'],
  ['alignment-baseline', 'alignment-baseline'],
  ['letter-spacing', 'letter-spacing'],
]);

const PAINT_REF_ATTRS = new Set<string>(['fill', 'stroke', 'marker-end', 'marker-start', 'marker-mid']);
const FRAGMENT_ID_PATTERN = /^#[A-Za-z0-9_.:-]+$/;
const PAINT_URL_FRAGMENT_PATTERN = /^url\(\s*#[A-Za-z0-9_.:-]+\s*\)$/i;
const DATA_ATTR_PATTERN = /^data-[a-z0-9-]+$/;

function stripControlAndWhitespace(value: string): string {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 32 && code !== 127) {
      result += value[i];
    }
  }
  return result;
}

function isSafeSvgHref(rawValue: string): boolean {
  const compact = stripControlAndWhitespace(rawValue);
  if (!compact) return false;
  if (FRAGMENT_ID_PATTERN.test(compact)) return true;
  try {
    const parsed = new URL(compact);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeSvgAttributeValue(attrLowerName: string, rawValue: string): boolean {
  const compactLower = stripControlAndWhitespace(rawValue).toLowerCase();
  if (
    compactLower.includes('javascript:') ||
    compactLower.includes('vbscript:') ||
    compactLower.includes('data:')
  ) {
    return false;
  }
  if (PAINT_URL_FRAGMENT_PATTERN.test(rawValue.trim())) {
    return PAINT_REF_ATTRS.has(attrLowerName);
  }
  if (/url\s*\(/i.test(rawValue)) {
    return false;
  }
  return true;
}

function copySafeSvgAttributes(sourceEl: Element, targetEl: Element, canonicalTag: string): void {
  for (const attr of Array.from(sourceEl.attributes)) {
    const rawName = attr.name.toLowerCase();
    const localLower = (attr.localName || attr.name).toLowerCase();
    if (rawName.startsWith('on') || localLower.startsWith('on') || rawName.startsWith('xmlns')) {
      continue;
    }
    if (
      canonicalTag === 'a' &&
      (rawName === 'href' || rawName === 'xlink:href' || localLower === 'href')
    ) {
      if (isSafeSvgHref(attr.value)) {
        targetEl.setAttribute('href', attr.value.trim());
      }
      continue;
    }
    if (DATA_ATTR_PATTERN.test(rawName)) {
      targetEl.setAttribute(rawName, attr.value);
      continue;
    }
    if (rawName.includes(':')) {
      continue;
    }
    const canonicalAttr = ALLOWED_SVG_ATTRS.get(localLower);
    if (!canonicalAttr) continue;
    if (isSafeSvgAttributeValue(localLower, attr.value)) {
      targetEl.setAttribute(canonicalAttr, attr.value);
    }
  }
}

function copySafeSvgChildren(
  sourceParent: Element,
  cleanParent: Element,
  outputDoc: Document,
  parentCanonicalTag: string,
): void {
  const allowOnlyText = TEXT_ONLY_SVG_TAGS.has(parentCanonicalTag);
  for (const child of Array.from(sourceParent.childNodes)) {
    if (child.nodeType === 3) {
      const text = child.textContent ?? '';
      if (text) {
        cleanParent.appendChild(outputDoc.createTextNode(text));
      }
      continue;
    }
    if (allowOnlyText || !(child instanceof Element)) {
      continue;
    }
    if (child.namespaceURI && child.namespaceURI !== SVG_NAMESPACE) {
      continue;
    }
    const localLower = (child.localName || child.nodeName).toLowerCase();
    const canonicalTag = ALLOWED_SVG_TAGS.get(localLower);
    if (!canonicalTag || canonicalTag === 'svg') {
      continue;
    }
    const cleanChild = outputDoc.createElementNS(SVG_NAMESPACE, canonicalTag);
    copySafeSvgAttributes(child, cleanChild, canonicalTag);
    copySafeSvgChildren(child, cleanChild, outputDoc, canonicalTag);
    cleanParent.appendChild(cleanChild);
  }
}

export function sanitizeInlineSvg(rawSvg: string): string {
  const trimmed = rawSvg.trim();
  if (!trimmed) return '';

  const ParserCtor = globalThis.DOMParser;
  const SerializerCtor = globalThis.XMLSerializer;
  if (!ParserCtor || !SerializerCtor) return '';

  let parsedDoc: Document;
  try {
    parsedDoc = new ParserCtor().parseFromString(trimmed, 'image/svg+xml');
  } catch {
    return '';
  }

  if (parsedDoc.getElementsByTagName('parsererror').length > 0) {
    return '';
  }

  const sourceRoot = parsedDoc.documentElement;
  if (!sourceRoot || (sourceRoot.localName || sourceRoot.nodeName).toLowerCase() !== 'svg') {
    return '';
  }
  if (sourceRoot.namespaceURI && sourceRoot.namespaceURI !== SVG_NAMESPACE) {
    return '';
  }

  let outputDoc: Document;
  try {
    outputDoc = new ParserCtor().parseFromString(`<svg xmlns="${SVG_NAMESPACE}"/>`, 'image/svg+xml');
  } catch {
    return '';
  }
  const cleanRoot = outputDoc.documentElement;
  if (!cleanRoot) return '';

  copySafeSvgAttributes(sourceRoot, cleanRoot, 'svg');
  copySafeSvgChildren(sourceRoot, cleanRoot, outputDoc, 'svg');

  try {
    return new SerializerCtor().serializeToString(cleanRoot);
  } catch {
    return '';
  }
}
