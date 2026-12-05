import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CircleDot, Landmark } from 'lucide-react';
import type { NettingSimulationResult } from '../engine/nettingEngine';

export type GraphRegimeMode = 'GROSS' | 'BILATERAL' | 'MULTILATERAL';

interface ObligationFlowGraphProps {
  result: NettingSimulationResult;
  mode: GraphRegimeMode;
  onChangeMode: (mode: GraphRegimeMode) => void;
}

function formatMillions(val: number): string {
  if (Math.abs(val) >= 1_000_000) {
    return `$${(val / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(val) >= 1_000) {
    return `$${(val / 1_000).toFixed(0)}K`;
  }
  return `$${Math.round(val)}`;
}

export const ObligationFlowGraph: React.FC<ObligationFlowGraphProps> = ({
  result,
  mode,
  onChangeMode,
}) => {
  const [hoveredBank, setHoveredBank] = useState<string | null>(null);
  const width = 620;
  const height = 400;
  const cx = width / 2;
  const cy = height / 2;
  const ringRadius = 138;

  const bankCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const n = Math.max(1, result.scenario.banks.length);
    result.scenario.banks.forEach((b, idx) => {
      const angle = (idx / n) * Math.PI * 2 - Math.PI / 2;
      map.set(b.id, {
        x: cx + Math.cos(angle) * ringRadius,
        y: cy + Math.sin(angle) * ringRadius,
      });
    });
    return map;
  }, [result.scenario.banks]);

  const cycleEdgeSet = useMemo(() => {
    const set = new Set<string>();
    for (const cycle of result.gridlock.rtgsGridlockCycles) {
      for (let i = 0; i < cycle.length; i++) {
        const u = cycle[i];
        const v = cycle[(i + 1) % cycle.length];
        set.add(`${u}->${v}`);
      }
    }
    return set;
  }, [result.gridlock.rtgsGridlockCycles]);

  const grossEdges = useMemo(() => {
    const list: Array<{ from: string; to: string; amount: number; isCycle: boolean }> = [];
    for (const from of Object.keys(result.matrix)) {
      for (const to of Object.keys(result.matrix[from])) {
        const amt = result.matrix[from][to];
        if (amt > 0) {
          list.push({
            from,
            to,
            amount: amt,
            isCycle: cycleEdgeSet.has(`${from}->${to}`),
          });
        }
      }
    }
    return list;
  }, [result.matrix, cycleEdgeSet]);

  const posMap = useMemo(
    () => new Map(result.multilateralPositions.map((p) => [p.bankId, p])),
    [result.multilateralPositions]
  );

  return (
    <div className="bg-[#0e1525] border border-slate-800 rounded-xl flex flex-col overflow-hidden">
      {/* Header + Regime Switcher */}
      <div className="px-4 py-3 border-b border-slate-800 bg-[#0b101d] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Obligation Flow Topology</h2>
          <p className="text-[11px] text-slate-400">
            {mode === 'GROSS' &&
              `${grossEdges.length} gross interbank edges · Red dashed = RTGS gridlock loop`}
            {mode === 'BILATERAL' &&
              `${result.bilateralEdges.length} netted bilateral obligations`}
            {mode === 'MULTILATERAL' &&
              `Central Counterparty (CCP) hub-and-spoke · ${result.metrics.multilateralTransferCount} net transfers`}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-900 border border-slate-700/80 rounded-lg p-1">
          <button
            type="button"
            onClick={() => onChangeMode('GROSS')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              mode === 'GROSS'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Gross (RTGS)
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('BILATERAL')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              mode === 'BILATERAL'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
            Bilateral
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('MULTILATERAL')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              mode === 'MULTILATERAL'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <CircleDot className="w-3 h-3" aria-hidden="true" />
            Multilateral CCP
          </button>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="relative bg-[#090e1a] flex items-center justify-center p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto max-h-[400px]"
          role="img"
          aria-label="Interbank obligation flow graph"
        >
          <defs>
            <marker
              id="arrow-blue"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            <marker
              id="arrow-red"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
            </marker>
            <marker
              id="arrow-emerald"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
            </marker>
            <marker
              id="arrow-amber"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
          </defs>

          {/* Subtle ring guide */}
          <circle
            cx={cx}
            cy={cy}
            r={ringRadius}
            fill="none"
            stroke="#1e293b"
            strokeDasharray="4 6"
          />

          {/* Mode: GROSS */}
          {mode === 'GROSS' &&
            grossEdges.map((e) => {
              const s = bankCoords.get(e.from);
              const t = bankCoords.get(e.to);
              if (!s || !t) return null;

              const hasReverse = grossEdges.some((o) => o.from === e.to && o.to === e.from);
              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const dist = Math.sqrt(dx * dx + dy * dy) || 1;
              const nx = -dy / dist;
              const ny = dx / dist;
              const curve = hasReverse ? 22 : 0;

              const sx = s.x + (dx / dist) * 28;
              const sy = s.y + (dy / dist) * 28;
              const tx = t.x - (dx / dist) * 30;
              const ty = t.y - (dy / dist) * 30;
              const mx = (sx + tx) / 2 + nx * curve;
              const my = (sy + ty) / 2 + ny * curve;

              const dim = hoveredBank && hoveredBank !== e.from && hoveredBank !== e.to;

              return (
                <g key={`${e.from}->${e.to}`} opacity={dim ? 0.18 : 0.92}>
                  <path
                    d={`M ${sx} ${sy} Q ${mx} ${my} ${tx} ${ty}`}
                    fill="none"
                    stroke={e.isCycle ? '#ef4444' : '#38bdf8'}
                    strokeWidth={e.isCycle ? 2.4 : 1.7}
                    strokeDasharray={e.isCycle ? '6 4' : undefined}
                    markerEnd={e.isCycle ? 'url(#arrow-red)' : 'url(#arrow-blue)'}
                  />
                  <rect
                    x={mx - 24}
                    y={my - 9}
                    width={48}
                    height={16}
                    rx={4}
                    fill="#090e1a"
                    stroke={e.isCycle ? '#7f1d1d' : '#1e293b'}
                  />
                  <text
                    x={mx}
                    y={my + 2.5}
                    textAnchor="middle"
                    className="fill-slate-200 text-[9.5px] font-semibold tabular-nums"
                  >
                    {formatMillions(e.amount)}
                  </text>
                </g>
              );
            })}

          {/* Mode: BILATERAL */}
          {mode === 'BILATERAL' &&
            result.bilateralEdges.map((e) => {
              const s = bankCoords.get(e.from);
              const t = bankCoords.get(e.to);
              if (!s || !t) return null;
              const dx = t.x - s.x;
              const dy = t.y - s.y;
              const dist = Math.sqrt(dx * dx + dy * dy) || 1;
              const sx = s.x + (dx / dist) * 28;
              const sy = s.y + (dy / dist) * 28;
              const tx = t.x - (dx / dist) * 30;
              const ty = t.y - (dy / dist) * 30;
              const mx = (sx + tx) / 2;
              const my = (sy + ty) / 2;
              const dim = hoveredBank && hoveredBank !== e.from && hoveredBank !== e.to;

              return (
                <g key={`${e.from}-${e.to}`} opacity={dim ? 0.2 : 0.95}>
                  <line
                    x1={sx}
                    y1={sy}
                    x2={tx}
                    y2={ty}
                    stroke={e.settled ? '#10b981' : '#f59e0b'}
                    strokeWidth={2.3}
                    markerEnd={e.settled ? 'url(#arrow-emerald)' : 'url(#arrow-amber)'}
                  />
                  <rect
                    x={mx - 26}
                    y={my - 9}
                    width={52}
                    height={17}
                    rx={4}
                    fill="#090e1a"
                    stroke={e.settled ? '#065f46' : '#78350f'}
                  />
                  <text
                    x={mx}
                    y={my + 3}
                    textAnchor="middle"
                    className="fill-slate-100 text-[10px] font-semibold tabular-nums"
                  >
                    {formatMillions(e.netAmount)}
                  </text>
                </g>
              );
            })}

          {/* Mode: MULTILATERAL CCP */}
          {mode === 'MULTILATERAL' && (
            <>
              {result.multilateralPositions.map((pos) => {
                const coord = bankCoords.get(pos.bankId);
                if (!coord || Math.abs(pos.resolvedNetPosition) < 0.01) return null;

                const isCreditor = pos.resolvedNetPosition > 0;
                const dx = coord.x - cx;
                const dy = coord.y - cy;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;

                // Creditor: CCP -> Bank; Debtor: Bank -> CCP
                const startX = isCreditor ? cx + (dx / dist) * 32 : coord.x - (dx / dist) * 28;
                const startY = isCreditor ? cy + (dy / dist) * 32 : coord.y - (dy / dist) * 28;
                const endX = isCreditor ? coord.x - (dx / dist) * 30 : cx + (dx / dist) * 34;
                const endY = isCreditor ? coord.y - (dy / dist) * 30 : cy + (dy / dist) * 34;

                const mx = (startX + endX) / 2;
                const my = (startY + endY) / 2;
                const dim = hoveredBank && hoveredBank !== pos.bankId;

                return (
                  <g key={`ccp-${pos.bankId}`} opacity={dim ? 0.2 : 0.95}>
                    <line
                      x1={startX}
                      y1={startY}
                      x2={endX}
                      y2={endY}
                      stroke={isCreditor ? '#10b981' : '#f59e0b'}
                      strokeWidth={2.5}
                      markerEnd={isCreditor ? 'url(#arrow-emerald)' : 'url(#arrow-amber)'}
                    />
                    <rect
                      x={mx - 26}
                      y={my - 9}
                      width={52}
                      height={17}
                      rx={4}
                      fill="#090e1a"
                      stroke={isCreditor ? '#065f46' : '#78350f'}
                    />
                    <text
                      x={mx}
                      y={my + 3}
                      textAnchor="middle"
                      className="fill-slate-100 text-[10px] font-semibold tabular-nums"
                    >
                      {formatMillions(Math.abs(pos.resolvedNetPosition))}
                    </text>
                  </g>
                );
              })}

              {/* Center CCP Node */}
              <g>
                <circle
                  cx={cx}
                  cy={cy}
                  r={30}
                  fill="#0f172a"
                  stroke="#10b981"
                  strokeWidth={2.2}
                />
                <text
                  x={cx}
                  y={cy - 2}
                  textAnchor="middle"
                  className="fill-emerald-300 text-[11px] font-bold"
                >
                  CCP
                </text>
                <text
                  x={cx}
                  y={cy + 11}
                  textAnchor="middle"
                  className="fill-slate-400 text-[8.5px]"
                >
                  CLEARING
                </text>
              </g>
            </>
          )}

          {/* Participating Bank Nodes */}
          {result.scenario.banks.map((b) => {
            const coord = bankCoords.get(b.id);
            if (!coord) return null;
            const pos = posMap.get(b.id);
            const net = pos?.resolvedNetPosition ?? 0;
            const isHovered = hoveredBank === b.id;

            return (
              <g
                key={b.id}
                transform={`translate(${coord.x}, ${coord.y})`}
                onMouseEnter={() => setHoveredBank(b.id)}
                onMouseLeave={() => setHoveredBank(null)}
                className="cursor-pointer"
              >
                <circle
                  r={25}
                  fill="#111827"
                  stroke={
                    isHovered
                      ? '#ffffff'
                      : net > 0
                      ? '#10b981'
                      : net < 0
                      ? '#f59e0b'
                      : '#475569'
                  }
                  strokeWidth={isHovered ? 2.5 : 2}
                />
                <text
                  y={-2}
                  textAnchor="middle"
                  className="fill-slate-100 text-[11px] font-bold"
                >
                  {b.id}
                </text>
                <text
                  y={11}
                  textAnchor="middle"
                  className="fill-slate-400 text-[8.5px] tabular-nums"
                >
                  {formatMillions(b.openingLiquidity)}
                </text>
              </g>
            );
          })}
        </svg>

        {mode !== 'MULTILATERAL' && (
          <div className="absolute bottom-2.5 right-3 flex items-center gap-1.5 text-[11px] text-slate-400 bg-slate-900/90 border border-slate-800 rounded-md px-2.5 py-1">
            <Landmark className="w-3 h-3 text-slate-400" aria-hidden="true" />
            Hover any bank node to isolate its flows
          </div>
        )}
      </div>
    </div>
  );
};
