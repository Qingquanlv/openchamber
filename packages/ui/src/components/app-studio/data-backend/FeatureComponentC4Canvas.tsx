import React from 'react';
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

interface FeatureComponentC4CanvasProps {
  layout: ComponentC4Layout | null;
  loading: boolean;
  selectedNodeId: string | null;
  selectedNode: ComponentC4Node | null;
  onSelectNode: (node: ComponentC4Node) => void;
  onOpenSourceFile: (sourcePath: string) => void;
  onJumpToPreviewRoute: (rawRoute: string) => void;
}

export const FeatureComponentC4Canvas: React.FC<FeatureComponentC4CanvasProps> = ({
  layout,
  loading,
  selectedNodeId,
  selectedNode,
  onSelectNode,
  onOpenSourceFile,
  onJumpToPreviewRoute,
}) => {
  return (
    <div
      data-component-c4-panel="true"
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
        <span>LikeC4 Component 视图（点击组件可带入左侧对话调整）</span>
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

      <div className="min-h-0 flex-1 overflow-auto bg-muted/20 p-4">
        {layout && layout.nodes.length > 0 ? (
          <svg
            data-component-c4-diagram="true"
            role="img"
            aria-label={layout.title}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={layout.width}
            height={layout.height}
            className="rounded-lg border border-border/60 bg-background"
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
