import type { StudioErdData } from '@/hooks/useAppStudioDataBackend';

type StudioErdTable = StudioErdData['tables'][number];
export type StudioErdColumn = StudioErdTable['columns'][number];

export interface ErdPoint {
  x: number;
  y: number;
}

export interface ErdPositionedTable {
  name: string;
  modelName: string | null;
  change: StudioErdTable['change'];
  x: number;
  y: number;
  width: number;
  height: number;
  columns: StudioErdColumn[];
}

export interface ErdRoutedEdge {
  id: string;
  source: string;
  target: string;
  sourceTable: string;
  targetTable: string;
  points: ErdPoint[];
}

export interface ErdDiagramLayout {
  width: number;
  height: number;
  headerHeight: number;
  rowHeight: number;
  tables: ErdPositionedTable[];
  edges: ErdRoutedEdge[];
}

const HEADER_HEIGHT = 36;
const ROW_HEIGHT = 26;
const CARD_WIDTH = 280;
const COL_GAP = 76;
const ROW_GAP = 44;
const PADDING = 28;

export function computeErdLayout(erd: StudioErdData): ErdDiagramLayout {
  const count = erd.tables.length;
  if (count === 0) {
    return {
      width: 640,
      height: 240,
      headerHeight: HEADER_HEIGHT,
      rowHeight: ROW_HEIGHT,
      tables: [],
      edges: [],
    };
  }

  const colCount = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(count))));
  const rowCount = Math.ceil(count / colCount);
  const rowHeights: number[] = Array.from({ length: rowCount }, () => 0);

  const heights = erd.tables.map(
    (tbl) => HEADER_HEIGHT + Math.max(tbl.columns.length, 1) * ROW_HEIGHT,
  );
  erd.tables.forEach((_, index) => {
    const row = Math.floor(index / colCount);
    if (heights[index] > rowHeights[row]) {
      rowHeights[row] = heights[index];
    }
  });

  const rowYOffsets: number[] = [];
  let cursorY = PADDING;
  for (let row = 0; row < rowCount; row += 1) {
    rowYOffsets.push(cursorY);
    cursorY += rowHeights[row] + ROW_GAP;
  }

  const fieldAnchors = new Map<string, { leftX: number; rightX: number; y: number }>();
  const tableByName = new Map<string, ErdPositionedTable>();

  const positionedTables: ErdPositionedTable[] = erd.tables.map((tbl, index) => {
    const col = index % colCount;
    const row = Math.floor(index / colCount);
    const x = PADDING + col * (CARD_WIDTH + COL_GAP);
    const y = rowYOffsets[row];
    const height = heights[index];

    tbl.columns.forEach((column, colIdx) => {
      const centerY = y + HEADER_HEIGHT + colIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
      fieldAnchors.set(`${tbl.name}.${column.name}`, {
        leftX: x,
        rightX: x + CARD_WIDTH,
        y: centerY,
      });
    });

    const positioned: ErdPositionedTable = {
      name: tbl.name,
      modelName: tbl.model_name ?? null,
      change: tbl.change,
      x,
      y,
      width: CARD_WIDTH,
      height,
      columns: tbl.columns,
    };
    tableByName.set(tbl.name, positioned);
    return positioned;
  });

  const routedEdges: ErdRoutedEdge[] = erd.edges.map((edge, index) => {
    const srcTable = tableByName.get(edge.source_table);
    const dstTable = tableByName.get(edge.target_table);
    const srcAnchor = fieldAnchors.get(edge.source) ?? {
      leftX: srcTable?.x ?? PADDING,
      rightX: (srcTable?.x ?? PADDING) + CARD_WIDTH,
      y: (srcTable?.y ?? PADDING) + HEADER_HEIGHT / 2,
    };
    const dstAnchor = fieldAnchors.get(edge.target) ?? {
      leftX: dstTable?.x ?? PADDING,
      rightX: (dstTable?.x ?? PADDING) + CARD_WIDTH,
      y: (dstTable?.y ?? PADDING) + HEADER_HEIGHT / 2,
    };

    let points: ErdPoint[];
    if (srcAnchor.leftX === dstAnchor.leftX) {
      const gutterX = srcAnchor.rightX + 24 + (index % 3) * 8;
      points = [
        { x: srcAnchor.rightX, y: srcAnchor.y },
        { x: gutterX, y: srcAnchor.y },
        { x: gutterX, y: dstAnchor.y },
        { x: dstAnchor.rightX, y: dstAnchor.y },
      ];
    } else if (srcAnchor.rightX < dstAnchor.leftX) {
      const midX = (srcAnchor.rightX + dstAnchor.leftX) / 2 + ((index % 3) - 1) * 6;
      points = [
        { x: srcAnchor.rightX, y: srcAnchor.y },
        { x: midX, y: srcAnchor.y },
        { x: midX, y: dstAnchor.y },
        { x: dstAnchor.leftX, y: dstAnchor.y },
      ];
    } else {
      const midX = (dstAnchor.rightX + srcAnchor.leftX) / 2 + ((index % 3) - 1) * 6;
      points = [
        { x: srcAnchor.leftX, y: srcAnchor.y },
        { x: midX, y: srcAnchor.y },
        { x: midX, y: dstAnchor.y },
        { x: dstAnchor.rightX, y: dstAnchor.y },
      ];
    }

    return {
      id: `${edge.source}->${edge.target}`,
      source: edge.source,
      target: edge.target,
      sourceTable: edge.source_table,
      targetTable: edge.target_table,
      points,
    };
  });

  const width = Math.max(640, PADDING * 2 + colCount * CARD_WIDTH + Math.max(colCount - 1, 0) * COL_GAP);
  const height = Math.max(240, cursorY - ROW_GAP + PADDING);

  return {
    width,
    height,
    headerHeight: HEADER_HEIGHT,
    rowHeight: ROW_HEIGHT,
    tables: positionedTables,
    edges: routedEdges,
  };
}
