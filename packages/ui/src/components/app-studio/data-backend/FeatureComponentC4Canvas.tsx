import React from 'react';
import type { FeatureDiagramHubData } from '@/hooks/useAppStudioDataBackend';
import { useI18n } from '@/lib/i18n';
import type { C4ChangeTag, ComponentC4Layout, ComponentC4Node } from './componentC4Parser';

const C4_SVG_NODE_STYLE_MAP = new Map<
  C4ChangeTag,
  { stroke: string; fill: string; badgeBg: string; badgeText: string }
>([
  ['added', { stroke: '#10b981', fill: '#ecfdf5', badgeBg: '#d1fae5', badgeText: '#065f46' }],
  ['modified', { stroke: '#f59e0b', fill: '#fffbeb', badgeBg: '#fef3c7', badgeText: '#92400e' }],
  ['deprecated', { stroke: '#ef4444', fill: '#fef2f2', badgeBg: '#fee2e2', badgeText: '#991b1b' }],
  ['existing', { stroke: '#94a3b8', fill: '#ffffff', badgeBg: '#f1f5f9', badgeText: '#475569' }],
]);

const C4_CHANGE_LABELS = new Map<C4ChangeTag, string>([
  ['added', '新增'],
  ['modified', '修改'],
  ['deprecated', '废弃'],
  ['existing', '已有'],
]);

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function buildOrthoPath(x1: number, y1: number, x2: number, y2: number, midX: number): string {
  if (Math.abs(y1 - y2) < 1) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const r = Math.min(8, Math.abs(y2 - y1) / 2, Math.abs(midX - x1) / 2, Math.abs(x2 - midX) / 2);
  const dy = y2 > y1 ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `L ${midX - r} ${y1}`,
    `Q ${midX} ${y1} ${midX} ${y1 + dy * r}`,
    `L ${midX} ${y2 - dy * r}`,
    `Q ${midX} ${y2} ${midX + r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

interface C4Card {
  id: string;
  col: number;
  tag: string;
  title: string;
  sub: string;
  badge?: string;
  focal?: boolean;
  featureId?: string;
  uiRoute?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface C4Edge {
  id: string;
  from: string;
  to: string;
  focal?: boolean;
  blocked?: boolean;
  label?: string;
}

interface FeatureComponentC4CanvasProps {
  layout: ComponentC4Layout | null;
  loading: boolean;
  selectedNodeId: string | null;
  selectedNode: ComponentC4Node | null;
  onSelectNode: (node: ComponentC4Node) => void;
  onOpenSourceFile: (sourcePath: string) => void;
  onJumpToPreviewRoute: (rawRoute: string) => void;
  // Multi-role editorial C4 props
  actors?: FeatureDiagramHubData['actors'];
  features?: FeatureDiagramHubData['features'];
  cases?: FeatureDiagramHubData['cases'];
  roleModuleEdges?: FeatureDiagramHubData['role_module_edges'];
  databaseLabel?: string;
  selectedRoles?: ReadonlySet<string>;
  selectedFeatures?: ReadonlySet<string>;
  onSelectModuleForFlow?: (featureId: string) => void;
  onAttachC4ItemToChat?: (label: string, codeLines: string[]) => void;
}

export const FeatureComponentC4Canvas: React.FC<FeatureComponentC4CanvasProps> = ({
  layout,
  loading,
  selectedNodeId,
  selectedNode,
  onSelectNode,
  onOpenSourceFile,
  onJumpToPreviewRoute,
  actors = [],
  features = [],
  cases = [],
  roleModuleEdges = [],
  databaseLabel = 'PostgreSQL',
  selectedRoles,
  selectedFeatures,
  onSelectModuleForFlow,
  onAttachC4ItemToChat,
}) => {
  const { t } = useI18n();
  const architectureTitle = t('studio.architecture.title');
  const useMultiRoleC4 = actors.length > 0 && features.length > 0;

  const multiRoleGraph = React.useMemo(() => {
    if (!useMultiRoleC4) return null;

    const visibleActors =
      selectedRoles && selectedRoles.size > 0
        ? actors.filter((a) => selectedRoles.has(a.actor_id))
        : actors;
    const visibleFeatures =
      selectedFeatures && selectedFeatures.size > 0
        ? features.filter((f) => selectedFeatures.has(f.feature_id))
        : features;

    if (visibleActors.length === 0 || visibleFeatures.length === 0) {
      return { width: 880, height: 260, columns: [] as Array<{ title: string; x: number; w: number }>, cards: [] as C4Card[], edges: [] as C4Edge[], tableCollapsed: false };
    }

    const visibleActorSet = new Set(visibleActors.map((a) => a.actor_id));
    const visibleFeatureSet = new Set(visibleFeatures.map((f) => f.feature_id));

    // Collect distinct UI routes from selected features
    const uiRoutesMap = new Map<string, { route: string; featureIds: string[]; focal: boolean }>();
    for (const feat of visibleFeatures) {
      const isFocal = feat.change === 'added' || feat.change === 'modified';
      for (const rawRoute of feat.ui_routes) {
        const cleaned = rawRoute.replace(/^ui-route:/, '').trim();
        if (!cleaned) continue;
        const existing = uiRoutesMap.get(cleaned);
        if (existing) {
          if (!existing.featureIds.includes(feat.feature_id)) {
            existing.featureIds.push(feat.feature_id);
          }
          if (isFocal) existing.focal = true;
        } else {
          uiRoutesMap.set(cleaned, {
            route: cleaned,
            featureIds: [feat.feature_id],
            focal: isFocal,
          });
        }
      }
    }
    const uiRoutes = Array.from(uiRoutesMap.values());
    const hasUiCol = uiRoutes.length > 0;

    // Collect tables & outbound middlewares from selected features / cases
    const tableFeatureMap = new Map<string, { table: string; featureIds: Set<string>; focal: boolean }>();
    for (const feat of visibleFeatures) {
      const isFocal = feat.change === 'added' || feat.change === 'modified';
      for (const rawTable of feat.table_ids) {
        const table = rawTable.replace(/^table:/, '').trim();
        if (!table) continue;
        const existing = tableFeatureMap.get(table);
        if (existing) {
          existing.featureIds.add(feat.feature_id);
          if (isFocal) existing.focal = true;
        } else {
          tableFeatureMap.set(table, {
            table,
            featureIds: new Set([feat.feature_id]),
            focal: isFocal,
          });
        }
      }
    }

    const outboundFeatureMap = new Map<string, { kind: string; featureIds: Set<string>; focal: boolean }>();
    for (const c of cases) {
      if (c.feature_id && !visibleFeatureSet.has(c.feature_id)) continue;
      const isFocal = c.change === 'added' || c.change === 'modified';
      for (const step of c.steps) {
        if (step.kind === 'outbound') {
          const kind = (step.outbound_kind || 'http').toLowerCase();
          const existing = outboundFeatureMap.get(kind);
          if (existing) {
            if (c.feature_id) existing.featureIds.add(c.feature_id);
            if (isFocal) existing.focal = true;
          } else {
            outboundFeatureMap.set(kind, {
              kind,
              featureIds: new Set(c.feature_id ? [c.feature_id] : []),
              focal: isFocal,
            });
          }
        }
      }
    }

    const distinctTables = Array.from(tableFeatureMap.values());
    const tableCollapsed = distinctTables.length > 6;

    const cardW = 196;
    const cardH = 74;
    const colGap = 66;
    const rowGap = 16;
    const padX = 28;
    const topHeaderY = 74;
    const cardsStartY = 104;

    const columnsMeta: Array<{ title: string; colIndex: number }> = [
      { title: '01 · 角色 (ACTORS)', colIndex: 0 },
    ];
    let nextCol = 1;
    const uiColIdx = hasUiCol ? nextCol++ : -1;
    if (hasUiCol) {
      columnsMeta.push({ title: '02 · 前端页面 (WEB UI)', colIndex: uiColIdx });
    }
    const modColIdx = nextCol++;
    columnsMeta.push({
      title: hasUiCol ? '03 · 后端模块 (FASTAPI)' : '02 · 后端模块 (FASTAPI)',
      colIndex: modColIdx,
    });
    const dataColIdx = nextCol++;
    columnsMeta.push({
      title: hasUiCol ? '04 · 数据与中间件 (DATA)' : '03 · 数据与中间件 (DATA)',
      colIndex: dataColIdx,
    });

    const colX = (idx: number) => padX + idx * (cardW + colGap);
    const columns = columnsMeta.map((c) => ({
      title: c.title,
      x: colX(c.colIndex),
      w: cardW,
    }));

    const cards: C4Card[] = [];
    const cardById = new Map<string, C4Card>();

    const placeCol = (colIndex: number, rawItems: Array<Omit<C4Card, 'col' | 'x' | 'y' | 'w' | 'h'>>) => {
      rawItems.forEach((item, idx) => {
        const card: C4Card = {
          ...item,
          col: colIndex,
          x: colX(colIndex),
          y: cardsStartY + idx * (cardH + rowGap),
          w: cardW,
          h: cardH,
        };
        cards.push(card);
        cardById.set(card.id, card);
      });
    };

    // Col 0: Actors
    placeCol(
      0,
      visibleActors.map((actor) => ({
        id: `actor:${actor.actor_id}`,
        tag: 'ACTOR',
        title: actor.label,
        sub: actor.actor_id,
        badge: actor.role || undefined,
      })),
    );

    // Optional UI Col
    if (hasUiCol) {
      placeCol(
        uiColIdx,
        uiRoutes.map((entry) => ({
          id: `ui:${entry.route}`,
          tag: 'WEB UI',
          title: entry.route,
          sub: `${entry.featureIds.length} 个关联模块`,
          badge: entry.focal ? '本次改动' : undefined,
          focal: entry.focal,
          uiRoute: entry.route,
        })),
      );
    }

    // Module Col
    placeCol(
      modColIdx,
      visibleFeatures.map((feat) => {
        const focal = feat.change === 'added' || feat.change === 'modified';
        return {
          id: `mod:${feat.feature_id}`,
          tag: 'FASTAPI · MODULE',
          title: feat.title,
          sub: `${feat.route_ids.length} API · ${feat.case_count} 用例`,
          badge: focal ? (feat.change === 'added' ? '新增' : '修改') : undefined,
          focal,
          featureId: feat.feature_id,
        };
      }),
    );

    // Data & Middleware Col
    const dataItems: Array<Omit<C4Card, 'col' | 'x' | 'y' | 'w' | 'h'>> = [];
    if (tableCollapsed) {
      const anyFocal = distinctTables.some((t) => t.focal);
      const previewTables = distinctTables
        .slice(0, 3)
        .map((t) => t.table)
        .join(', ');
      dataItems.push({
        id: 'db:primary',
        tag: 'DATASTORE · DB',
        title: databaseLabel,
        sub: `${distinctTables.length} 张表 (${previewTables}…)`,
        badge: anyFocal ? '涉及改动' : undefined,
        focal: anyFocal,
      });
    } else if (distinctTables.length > 0) {
      for (const entry of distinctTables) {
        dataItems.push({
          id: `table:${entry.table}`,
          tag: `${databaseLabel.toUpperCase()} · TABLE`,
          title: `table:${entry.table}`,
          sub: `${entry.featureIds.size} 个模块读写`,
          badge: entry.focal ? '涉及改动' : undefined,
          focal: entry.focal,
        });
      }
    } else {
      dataItems.push({
        id: 'db:primary',
        tag: 'DATASTORE · DB',
        title: databaseLabel,
        sub: '主数据库实例',
      });
    }

    for (const entry of outboundFeatureMap.values()) {
      dataItems.push({
        id: `outbound:${entry.kind}`,
        tag: `OUTBOUND · ${entry.kind.toUpperCase()}`,
        title: entry.kind.toUpperCase(),
        sub: `${entry.featureIds.size} 个模块调用`,
        focal: entry.focal,
      });
    }
    placeCol(dataColIdx, dataItems);

    // Build edges
    const edges: C4Edge[] = [];
    const seenEdgeIds = new Set<string>();
    const addEdge = (edge: C4Edge) => {
      if (seenEdgeIds.has(edge.id)) return;
      if (!cardById.has(edge.from) || !cardById.has(edge.to)) return;
      seenEdgeIds.add(edge.id);
      edges.push(edge);
    };

    const relevantRoleEdges = roleModuleEdges.filter(
      (e) => visibleActorSet.has(e.actor_id) && visibleFeatureSet.has(e.feature_id),
    );

    if (hasUiCol) {
      // Actor -> UI (via edge.ui_route or feature's ui_routes) & UI -> Module
      for (const edge of relevantRoleEdges) {
        const feat = visibleFeatures.find((f) => f.feature_id === edge.feature_id);
        const edgeRoute = edge.ui_route?.replace(/^ui-route:/, '').trim();
        const routes = edgeRoute
          ? [edgeRoute]
          : (feat?.ui_routes.map((r) => r.replace(/^ui-route:/, '').trim()).filter(Boolean) ?? []);
        const isBlocked = edge.access === 'block';
        const isFocal = Boolean(edge.changed || (feat && (feat.change === 'added' || feat.change === 'modified')));
        if (routes.length > 0) {
          for (const route of routes) {
            addEdge({
              id: `actor:${edge.actor_id}->ui:${route}`,
              from: `actor:${edge.actor_id}`,
              to: `ui:${route}`,
              focal: isFocal && !isBlocked,
              blocked: isBlocked,
              label: isBlocked ? (edge.label || '401') : undefined,
            });
          }
        } else {
          addEdge({
            id: `actor:${edge.actor_id}->mod:${edge.feature_id}`,
            from: `actor:${edge.actor_id}`,
            to: `mod:${edge.feature_id}`,
            focal: isFocal && !isBlocked,
            blocked: isBlocked,
            label: isBlocked ? (edge.label || '401') : undefined,
          });
        }
      }
      for (const entry of uiRoutes) {
        for (const fid of entry.featureIds) {
          const feat = visibleFeatures.find((f) => f.feature_id === fid);
          const isFocal = feat ? feat.change === 'added' || feat.change === 'modified' : false;
          addEdge({
            id: `ui:${entry.route}->mod:${fid}`,
            from: `ui:${entry.route}`,
            to: `mod:${fid}`,
            focal: isFocal,
          });
        }
      }
    } else {
      for (const edge of relevantRoleEdges) {
        const feat = visibleFeatures.find((f) => f.feature_id === edge.feature_id);
        const isBlocked = edge.access === 'block';
        const isFocal = Boolean(edge.changed || (feat && (feat.change === 'added' || feat.change === 'modified')));
        addEdge({
          id: `actor:${edge.actor_id}->mod:${edge.feature_id}`,
          from: `actor:${edge.actor_id}`,
          to: `mod:${edge.feature_id}`,
          focal: isFocal && !isBlocked,
          blocked: isBlocked,
          label: isBlocked ? (edge.label || '401') : undefined,
        });
      }
    }

    // Module -> Data / Outbound
    for (const feat of visibleFeatures) {
      const isFocal = feat.change === 'added' || feat.change === 'modified';
      if (tableCollapsed) {
        if (feat.table_ids.length > 0) {
          addEdge({
            id: `mod:${feat.feature_id}->db:primary`,
            from: `mod:${feat.feature_id}`,
            to: 'db:primary',
            focal: isFocal,
          });
        }
      } else {
        for (const rawTable of feat.table_ids) {
          const table = rawTable.replace(/^table:/, '').trim();
          if (!table) continue;
          addEdge({
            id: `mod:${feat.feature_id}->table:${table}`,
            from: `mod:${feat.feature_id}`,
            to: `table:${table}`,
            focal: isFocal,
          });
        }
      }
    }

    for (const entry of outboundFeatureMap.values()) {
      for (const fid of entry.featureIds) {
        addEdge({
          id: `mod:${fid}->outbound:${entry.kind}`,
          from: `mod:${fid}`,
          to: `outbound:${entry.kind}`,
          focal: entry.focal,
        });
      }
    }

    const maxBottom = cards.reduce((acc, c) => Math.max(acc, c.y + c.h), cardsStartY + 120);
    const width = padX * 2 + columns.length * cardW + Math.max(0, columns.length - 1) * colGap;
    const height = maxBottom + 36;

    return { width, height, columns, cards, edges, tableCollapsed, topHeaderY };
  }, [useMultiRoleC4, actors, features, cases, roleModuleEdges, databaseLabel, selectedRoles, selectedFeatures]);

  if (useMultiRoleC4 && multiRoleGraph) {
    const cardMap = new Map(multiRoleGraph.cards.map((c) => [c.id, c]));
    return (
      <div
        data-component-c4-panel="true"
        data-c4-multirole="true"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
          <span>
            {architectureTitle} · {t('studio.architecture.drillDown')}
            {multiRoleGraph.tableCollapsed ? ` · 已自动聚合为 ${databaseLabel} 容器` : ''}
          </span>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-[2px] w-3 bg-amber-500" />
              改动焦点
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3 border-t-[1.5px] border-dashed border-rose-500" />
              权限拦截
            </span>
          </div>
        </div>

        <div className="min-h-0 min-w-0 flex-1 overflow-auto bg-muted/15 p-4">
          {multiRoleGraph.cards.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              当前筛选条件下暂无可展示的架构节点。
            </div>
          ) : (
            <svg
              data-component-c4-diagram="true"
              role="img"
              aria-label={architectureTitle}
              viewBox={`0 0 ${multiRoleGraph.width} ${multiRoleGraph.height}`}
              width={multiRoleGraph.width}
              height={multiRoleGraph.height}
              className="block h-auto max-w-full rounded-md border border-border/70 bg-background text-foreground"
            >
              <defs>
                <pattern
                  id="oc-c4-grid-16"
                  width="16"
                  height="16"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 16 0 L 0 0 0 16"
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.06"
                    strokeWidth="1"
                  />
                </pattern>
                <marker
                  id="oc-c4-arrow-default"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 1 1 L 9 5 L 1 9 Z" fill="currentColor" fillOpacity="0.55" />
                </marker>
                <marker
                  id="oc-c4-arrow-focal"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 1 1 L 9 5 L 1 9 Z" fill="#d97706" />
                </marker>
                <marker
                  id="oc-c4-arrow-blocked"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 1 1 L 9 5 L 1 9 Z" fill="#dc2626" />
                </marker>
              </defs>

              <rect
                x="0"
                y="0"
                width={multiRoleGraph.width}
                height={multiRoleGraph.height}
                fill="url(#oc-c4-grid-16)"
              />

              {/* Editorial header */}
              <text
                x="28"
                y="26"
                fontSize="10"
                fontWeight="700"
                letterSpacing="1.2"
                fill="#d97706"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {architectureTitle} · {t('studio.architecture.topology')}
              </text>
              <text x="28" y="46" fontSize="14" fontWeight="700" fill="currentColor">
                角色 → 页面 → 后端模块 → 数据与中间件
              </text>
              <line
                x1="28"
                y1="58"
                x2={multiRoleGraph.width - 28}
                y2="58"
                stroke="currentColor"
                strokeOpacity="0.12"
                strokeWidth="1"
              />

              {/* Column headers */}
              {multiRoleGraph.columns.map((col) => (
                <g key={col.title}>
                  <text
                    x={col.x}
                    y={84}
                    fontSize="10"
                    fontWeight="600"
                    letterSpacing="0.6"
                    fill="currentColor"
                    fillOpacity="0.55"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                  >
                    {col.title}
                  </text>
                  <line
                    x1={col.x}
                    y1={91}
                    x2={col.x + col.w}
                    y2={91}
                    stroke="currentColor"
                    strokeOpacity="0.14"
                    strokeWidth="1"
                  />
                </g>
              ))}

              {/* Orthogonal edges */}
              {multiRoleGraph.edges.map((edge, idx) => {
                const from = cardMap.get(edge.from);
                const to = cardMap.get(edge.to);
                if (!from || !to) return null;
                const x1 = from.x + from.w;
                const y1 = from.y + from.h / 2;
                const x2 = to.x;
                const y2 = to.y + to.h / 2;
                const stagger = ((idx % 3) - 1) * 6;
                const midX = (x1 + x2) / 2 + stagger;
                const stroke = edge.blocked ? '#dc2626' : edge.focal ? '#d97706' : 'currentColor';
                const strokeOpacity = edge.blocked || edge.focal ? 0.95 : 0.35;
                const markerEnd = edge.blocked
                  ? 'url(#oc-c4-arrow-blocked)'
                  : edge.focal
                    ? 'url(#oc-c4-arrow-focal)'
                    : 'url(#oc-c4-arrow-default)';
                return (
                  <g key={edge.id} data-c4-edge={edge.id}>
                    <path
                      d={buildOrthoPath(x1, y1, x2, y2, midX)}
                      fill="none"
                      stroke={stroke}
                      strokeOpacity={strokeOpacity}
                      strokeWidth={edge.focal || edge.blocked ? 1.6 : 1.15}
                      strokeDasharray={edge.blocked ? '4 3' : undefined}
                      markerEnd={markerEnd}
                    />
                    {edge.label ? (
                      <g transform={`translate(${midX - 18} ${(y1 + y2) / 2 - 9})`}>
                        <rect
                          width="36"
                          height="18"
                          rx="3"
                          fill="var(--background, #ffffff)"
                          stroke="#dc2626"
                          strokeWidth="1"
                        />
                        <text
                          x="18"
                          y="12"
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fill="#dc2626"
                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                        >
                          {edge.label}
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })}

              {/* Cards */}
              {multiRoleGraph.cards.map((card) => {
                const isInteractive = Boolean(card.featureId || card.uiRoute || onAttachC4ItemToChat);
                return (
                  <g
                    key={card.id}
                    transform={`translate(${card.x} ${card.y})`}
                    data-c4-component-node={card.id}
                    data-c4-feature-card={card.featureId}
                    onClick={() => {
                      if (card.featureId && onSelectModuleForFlow) {
                        onSelectModuleForFlow(card.featureId);
                        return;
                      }
                      if (card.uiRoute) {
                        onJumpToPreviewRoute(card.uiRoute);
                        return;
                      }
                      onAttachC4ItemToChat?.(`${architectureTitle} · ${card.title}`, [
                        `Node: ${card.title} (${card.id})`,
                        `Role/Layer: ${card.tag}`,
                        `Detail: ${card.sub}`,
                      ]);
                    }}
                    style={{ cursor: isInteractive ? 'pointer' : 'default' }}
                  >
                    <rect
                      width={card.w}
                      height={card.h}
                      rx="4"
                      fill="var(--background, #ffffff)"
                      stroke={card.focal ? '#d97706' : 'currentColor'}
                      strokeOpacity={card.focal ? 1 : 0.22}
                      strokeWidth={card.focal ? 1.5 : 1}
                    />
                    <text
                      x="12"
                      y="20"
                      fontSize="9"
                      fontWeight="700"
                      letterSpacing="0.5"
                      fill={card.focal ? '#d97706' : 'currentColor'}
                      fillOpacity={card.focal ? 1 : 0.55}
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {truncateLabel(card.tag, 20)}
                    </text>
                    {card.badge ? (
                      <text
                        x={card.w - 10}
                        y="20"
                        textAnchor="end"
                        fontSize="9"
                        fontWeight="600"
                        fill={card.focal ? '#d97706' : 'currentColor'}
                        fillOpacity={card.focal ? 1 : 0.6}
                      >
                        {card.badge}
                      </text>
                    ) : null}
                    <text x="12" y="42" fontSize="12.5" fontWeight="700" fill="currentColor">
                      {truncateLabel(card.title, 20)}
                    </text>
                    <text
                      x="12"
                      y="60"
                      fontSize="10"
                      fill="currentColor"
                      fillOpacity="0.6"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {truncateLabel(card.sub, 24)}
                    </text>
                    <title>
                      {card.featureId
                        ? `${card.title} · ${t('studio.architecture.drillDown')}`
                        : `${card.title} · ${card.sub}`}
                    </title>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-component-c4-panel="true" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
        <span>{architectureTitle} · {t('studio.architecture.attach')}</span>
        <div className="flex items-center gap-3">
          {selectedNode?.source ? (
            <button
              type="button"
              data-c4-open-source="true"
              onClick={() => onOpenSourceFile(selectedNode.source!)}
              className="text-foreground underline"
            >
              查看 {selectedNode.title} 源码
            </button>
          ) : null}
          {selectedNode?.fdaId?.startsWith('ui-route:') ? (
            <button
              type="button"
              data-c4-jump-preview="true"
              onClick={() => onJumpToPreviewRoute(selectedNode.fdaId!)}
              className="text-foreground underline"
            >
              跳到页面预览
            </button>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-emerald-500" />
            新增
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-amber-500" />
            修改
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-rose-500" />
            废弃
          </span>
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-auto bg-muted/20 p-4">
        {layout && layout.nodes.length > 0 ? (
          <svg
            data-component-c4-diagram="true"
            role="img"
            aria-label={layout.title}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={layout.width}
            height={layout.height}
            className="block h-auto max-w-full rounded-lg border border-border/60 bg-background"
          >
            <defs>
              <marker
                id="c4-component-arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0 0 L8 4 L0 8 Z" fill="#64748b" />
              </marker>
            </defs>

            {layout.groups.map((group) => (
              <g key={group.id} data-c4-group={group.id}>
                <rect
                  x={group.x}
                  y={group.y}
                  width={group.width}
                  height={group.height}
                  rx={10}
                  fill="#f8fafc"
                  stroke="#cbd5e1"
                  strokeDasharray="5 3"
                  strokeWidth={1.2}
                />
                <text
                  x={group.x + 12}
                  y={group.y + 15}
                  fontSize={11}
                  fontWeight={600}
                  fill="#475569"
                >
                  {group.title}
                </text>
              </g>
            ))}

            {layout.edges.map((edge) => {
              const midX = (edge.x1 + edge.x2) / 2;
              const midY = (edge.y1 + edge.y2) / 2 - 6;
              const edgeColor =
                edge.change === 'added'
                  ? '#10b981'
                  : edge.change === 'modified'
                    ? '#f59e0b'
                    : edge.change === 'deprecated'
                      ? '#ef4444'
                      : '#64748b';
              return (
                <g key={edge.id} data-c4-edge={edge.id}>
                  <path
                    d={`M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`}
                    fill="none"
                    stroke={edgeColor}
                    strokeWidth={1.5}
                    strokeDasharray={edge.change === 'deprecated' ? '4 3' : undefined}
                    markerEnd="url(#c4-component-arrow)"
                  />
                  {edge.label ? (
                    <text
                      x={midX}
                      y={midY}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#475569"
                    >
                      {truncateLabel(edge.label, 24)}
                    </text>
                  ) : null}
                </g>
              );
            })}

            {layout.nodes.map((node) => {
              const style = C4_SVG_NODE_STYLE_MAP.get(node.change) ?? {
                stroke: '#94a3b8',
                fill: '#ffffff',
                badgeBg: '#f1f5f9',
                badgeText: '#475569',
              };
              const isSelected = selectedNodeId === node.id;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x} ${node.y})`}
                  data-c4-component-node={node.id}
                  onClick={() => onSelectNode(node)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    width={node.width}
                    height={node.height}
                    rx={8}
                    fill={style.fill}
                    stroke={style.stroke}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    strokeDasharray={node.change === 'deprecated' ? '4 3' : undefined}
                  />
                  <text
                    x={12}
                    y={24}
                    fontSize={12}
                    fontWeight={700}
                    fill="#0f172a"
                  >
                    {truncateLabel(node.title, 22)}
                  </text>
                  <text
                    x={12}
                    y={44}
                    fontSize={10}
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                  >
                    {truncateLabel(node.fdaId ?? node.kind, 26)}
                  </text>
                  {node.change !== 'existing' ? (
                    <>
                      <rect
                        x={node.width - 44}
                        y={10}
                        width={34}
                        height={16}
                        rx={4}
                        fill={style.badgeBg}
                      />
                      <text
                        x={node.width - 27}
                        y={21}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={600}
                        fill={style.badgeText}
                      >
                        {C4_CHANGE_LABELS.get(node.change) ?? node.change}
                      </text>
                    </>
                  ) : null}
                  <title>
                    {[node.title, node.fdaId, node.source ? `点击查看 ${node.source}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </title>
                </g>
              );
            })}
          </svg>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            {loading
              ? '正在编译 Component 组件图...'
              : '当前 Feature 暂无 LikeC4 组件拓扑。'}
          </div>
        )}
      </div>
    </div>
  );
};
