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
  const parent = node.parentId ? byId.get(node.parentId) : undefined;
  const parentIdent = parent?.ident ?? '';
  if (node.fdaId?.startsWith('ui-route:') || parentIdent === 'web' || parentIdent.startsWith('frontend')) {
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
  const childrenByParent = new Map<string, ComponentC4Node[]>();
  for (const node of parsed.nodes) {
    if (!node.parentId) continue;
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node);
    childrenByParent.set(node.parentId, list);
  }

  const includeSet = new Set(parsed.includedRefs);
  const leafCandidates = parsed.nodes.filter((node) => {
    const hasChildren = (childrenByParent.get(node.id)?.length ?? 0) > 0;
    if (includeSet.size > 0) {
      return includeSet.has(node.id);
    }
    return !hasChildren;
  });

  const visibleNodeSet = new Set<string>(leafCandidates.map((n) => n.id));
  const visibleNodes = parsed.nodes.filter((n) => visibleNodeSet.has(n.id));

  const layers: ComponentC4Node[][] = [[], [], []];
  for (const node of visibleNodes) {
    const layer = resolveNodeLayer(node, byId);
    layers[layer].push(node);
  }

  const NODE_W = 210;
  const NODE_H = 66;
  const COL_GAP = 86;
  const ROW_GAP = 22;
  const PAD_X = 32;
  const PAD_Y = 38;

  const nonEmptyLayers = layers
    .map((items, idx) => ({ idx, items }))
    .filter((entry) => entry.items.length > 0);

  const positionedNodes: ComponentC4PositionedNode[] = [];
  const positionedById = new Map<string, ComponentC4PositionedNode>();

  let maxBottom = 220;
  nonEmptyLayers.forEach((layerEntry, colIndex) => {
    const x = PAD_X + colIndex * (NODE_W + COL_GAP);
    layerEntry.items.forEach((node, rowIdx) => {
      const y = PAD_Y + rowIdx * (NODE_H + ROW_GAP);
      const placed: ComponentC4PositionedNode = {
        ...node,
        x,
        y,
        width: NODE_W,
        height: NODE_H,
      };
      positionedNodes.push(placed);
      positionedById.set(node.id, placed);
      maxBottom = Math.max(maxBottom, y + NODE_H + PAD_Y);
    });
  });

  const groups: ComponentC4GroupBox[] = [];
  for (const node of parsed.nodes) {
    if (node.kind !== 'container' || visibleNodeSet.has(node.id)) continue;
    const childPositions = positionedNodes.filter((child) => child.parentId === node.id);
    if (childPositions.length === 0) continue;
    const minX = Math.min(...childPositions.map((c) => c.x)) - 14;
    const minY = Math.min(...childPositions.map((c) => c.y)) - 26;
    const maxX = Math.max(...childPositions.map((c) => c.x + c.width)) + 14;
    const maxY = Math.max(...childPositions.map((c) => c.y + c.height)) + 14;
    groups.push({
      id: node.id,
      title: node.title,
      kind: 'container',
      change: node.change,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    });
  }

  const edges = parsed.edges.flatMap((edge) => {
    const src = positionedById.get(edge.source);
    const dst = positionedById.get(edge.target);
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

export function sanitizeInlineSvg(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}
