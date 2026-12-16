import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { StudioErdData } from '@/hooks/useAppStudioDataBackend';
import { computeErdLayout, type StudioErdColumn } from './erdLayout';

interface DatabaseErdCanvasProps {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  data: StudioErdData | null;
  error: string | null;
}

const ERD_CHANGE_STYLE_MAP = new Map<
  'existing' | 'added' | 'modified',
  { stroke: string; badgeBg: string; badgeText: string; badgeLabel: string }
>([
  [
    'added',
    {
      stroke: '#10b981',
      badgeBg: '#d1fae5',
      badgeText: '#065f46',
      badgeLabel: '新增',
    },
  ],
  [
    'modified',
    {
      stroke: '#f59e0b',
      badgeBg: '#fef3c7',
      badgeText: '#92400e',
      badgeLabel: '修改',
    },
  ],
  [
    'existing',
    {
      stroke: '#94a3b8',
      badgeBg: '#f1f5f9',
      badgeText: '#475569',
      badgeLabel: '已有',
    },
  ],
]);

function formatColumnDescriptors(col: StudioErdColumn): string {
  const flags = [
    col.primary_key ? 'PK' : '',
    col.foreign_keys.length > 0 ? 'FK' : '',
    col.unique && !col.primary_key ? 'UQ' : '',
    col.nullable ? 'NULL' : '',
  ].filter(Boolean);
  return [col.type, ...flags].filter(Boolean).join('  ');
}

export const DatabaseErdCanvas: React.FC<DatabaseErdCanvasProps> = ({
  status,
  data,
  error,
}) => {
  const erdLayout = React.useMemo(() => (data ? computeErdLayout(data) : null), [data]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {error ? (
        <div
          role="alert"
          className="m-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {status === 'loading' && !erdLayout ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>正在生成字段级 ER 图...</span>
        </div>
      ) : erdLayout && erdLayout.tables.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex shrink-0 items-center gap-3 border-b border-border/60 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
            <span>表数量：{erdLayout.tables.length}</span>
            <span>外键关系：{erdLayout.edges.length}</span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-emerald-500" />
              新增
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-amber-500" />
              修改
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-slate-400" />
              已有
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-muted/20 p-4">
            <svg
              data-erd-svg="true"
              role="img"
              aria-label="字段级外键 ER 图"
              viewBox={`0 0 ${erdLayout.width} ${erdLayout.height}`}
              width={erdLayout.width}
              height={erdLayout.height}
              className="rounded-lg border border-border/60 bg-background"
            >
              <defs>
                <marker
                  id="erd-fk-arrow"
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0 0 L8 4 L0 8 Z" fill="var(--muted-foreground)" />
                </marker>
              </defs>

              {erdLayout.edges.map((edge) => (
                <polyline
                  key={edge.id}
                  data-erd-edge={edge.id}
                  data-source-field={edge.source}
                  data-target-field={edge.target}
                  points={edge.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                  fill="none"
                  stroke="var(--muted-foreground)"
                  strokeWidth={1.5}
                  markerEnd="url(#erd-fk-arrow)"
                >
                  <title>{`${edge.source} → ${edge.target}`}</title>
                </polyline>
              ))}

              {erdLayout.tables.map((table) => {
                const style = ERD_CHANGE_STYLE_MAP.get(table.change) ?? {
                  stroke: '#94a3b8',
                  badgeBg: '#f1f5f9',
                  badgeText: '#475569',
                  badgeLabel: '已有',
                };
                return (
                  <g
                    key={table.name}
                    transform={`translate(${table.x} ${table.y})`}
                    data-erd-table={table.name}
                    data-erd-change={table.change}
                  >
                    <rect
                      width={table.width}
                      height={table.height}
                      rx={8}
                      fill="var(--background)"
                      stroke={style.stroke}
                      strokeWidth={1.5}
                    />
                    <rect
                      x={1}
                      y={1}
                      width={table.width - 2}
                      height={erdLayout.headerHeight - 1}
                      rx={7}
                      fill="var(--muted)"
                    />
                    <text
                      x={12}
                      y={erdLayout.headerHeight / 2}
                      dominantBaseline="middle"
                      fontSize={12}
                      fontWeight={700}
                      fill="var(--foreground)"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {table.name}
                    </text>
                    <rect
                      x={table.width - 46}
                      y={9}
                      width={34}
                      height={18}
                      rx={4}
                      fill={style.badgeBg}
                    />
                    <text
                      x={table.width - 29}
                      y={erdLayout.headerHeight / 2}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={10}
                      fontWeight={600}
                      fill={style.badgeText}
                    >
                      {style.badgeLabel}
                    </text>

                    {table.columns.map((col, idx) => {
                      const top = erdLayout.headerHeight + idx * erdLayout.rowHeight;
                      const middle = top + erdLayout.rowHeight / 2;
                      const descriptor = formatColumnDescriptors(col);
                      return (
                        <g key={col.name} data-erd-field={`${table.name}.${col.name}`}>
                          <line
                            x1={0}
                            x2={table.width}
                            y1={top}
                            y2={top}
                            stroke="var(--border)"
                            strokeWidth={1}
                          />
                          <text
                            x={12}
                            y={middle}
                            dominantBaseline="middle"
                            fontSize={11}
                            fontWeight={col.primary_key ? 700 : 500}
                            fill="var(--foreground)"
                            fontFamily="ui-monospace, SFMono-Regular, monospace"
                          >
                            {col.name}
                          </text>
                          <text
                            x={table.width - 12}
                            y={middle}
                            textAnchor="end"
                            dominantBaseline="middle"
                            fontSize={10}
                            fill="var(--muted-foreground)"
                            fontFamily="ui-monospace, SFMono-Regular, monospace"
                          >
                            {descriptor}
                          </text>
                          <title>
                            {[col.name, descriptor, ...col.foreign_keys].filter(Boolean).join(' · ')}
                          </title>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          当前项目暂无可供渲染的字段级 ER 图数据表。
        </div>
      )}
    </div>
  );
};
