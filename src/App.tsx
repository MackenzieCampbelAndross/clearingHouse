import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Download,
  Landmark,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  StepBack,
  StepForward,
  Upload,
} from 'lucide-react';
import {
  PRESET_SCENARIOS,
  parseScenarioJson,
  simulateClearinghouse,
  type ClearingPresetId,
  type ClearingScenario,
  type PaymentInstruction,
} from './engine/nettingEngine';
import {
  ObligationFlowGraph,
  type GraphRegimeMode,
} from './components/ObligationFlowGraph';

function fmtUsd(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  return `${sign}$${Math.round(abs).toLocaleString()}`;
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const [presetId, setPresetId] = useState<ClearingPresetId>('CLASSIC_GRIDLOCK');
  const [scenario, setScenario] = useState<ClearingScenario>(
    () => PRESET_SCENARIOS.CLASSIC_GRIDLOCK
  );
  const [rtgsStep, setRtgsStep] = useState<number>(
    PRESET_SCENARIOS.CLASSIC_GRIDLOCK.payments.length
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [graphMode, setGraphMode] = useState<GraphRegimeMode>('MULTILATERAL');
  const [matrixTab, setMatrixTab] = useState<'positions' | 'matrix'>('positions');
  const [importError, setImportError] = useState<string | null>(null);

  // Add payment form state
  const [newFrom, setNewFrom] = useState(scenario.banks[0]?.id ?? '');
  const [newTo, setNewTo] = useState(scenario.banks[1]?.id ?? '');
  const [newAmt, setNewAmt] = useState('25000000');
  const [newPriority, setNewPriority] = useState<'URGENT' | 'NORMAL'>('NORMAL');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const sim = useMemo(
    () => simulateClearinghouse(scenario, rtgsStep),
    [scenario, rtgsStep]
  );

  // Auto-play timer for step-by-step RTGS queue simulator
  useEffect(() => {
    if (!isPlaying) return;
    if (rtgsStep >= scenario.payments.length) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setRtgsStep((prev) => Math.min(scenario.payments.length, prev + 1));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isPlaying, rtgsStep, scenario.payments.length]);

  const handlePresetChange = (id: ClearingPresetId) => {
    const next = PRESET_SCENARIOS[id];
    setPresetId(id);
    setScenario(next);
    setRtgsStep(next.payments.length);
    setIsPlaying(false);
    setImportError(null);
    setNewFrom(next.banks[0]?.id ?? '');
    setNewTo(next.banks[1]?.id ?? '');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseScenarioJson(text);
      if (parsed.error || !parsed.scenario) {
        setImportError(parsed.error ?? 'Failed to import JSON.');
      } else {
        setImportError(null);
        setScenario(parsed.scenario);
        setRtgsStep(parsed.scenario.payments.length);
        setIsPlaying(false);
        setNewFrom(parsed.scenario.banks[0]?.id ?? '');
        setNewTo(parsed.scenario.banks[1]?.id ?? '');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleUpdateBankLiquidity = (bankId: string, val: number) => {
    setScenario((prev) => ({
      ...prev,
      banks: prev.banks.map((b) =>
        b.id === bankId ? { ...b, openingLiquidity: Math.max(0, val) } : b
      ),
    }));
  };

  const handleAddPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(newAmt);
    if (!newFrom || !newTo || newFrom === newTo || !Number.isFinite(amt) || amt <= 0) return;

    const nextPayment: PaymentInstruction = {
      id: `PMT-${String(scenario.payments.length + 1).padStart(2, '0')}`,
      from: newFrom,
      to: newTo,
      amount: amt,
      priority: newPriority,
      reference: `MANUAL-${scenario.payments.length + 1}`,
    };

    setScenario((prev) => {
      const updated = { ...prev, payments: [...prev.payments, nextPayment] };
      setRtgsStep(updated.payments.length);
      return updated;
    });
  };

  const deferredSet = useMemo(
    () => new Set(sim.gridlock.deferredPaymentIds),
    [sim.gridlock.deferredPaymentIds]
  );

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800/90 bg-[#0c1220] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Landmark className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-slate-100">
              Payment Clearinghouse &amp; Multilateral Netting Simulator
            </h1>
            <p className="text-xs text-slate-400">
              RTGS Gross vs. Bilateral vs. Multilateral CCP Netting ·{' '}
              <span className="text-slate-300 font-medium">{scenario.name}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Clearing scenario preset"
            value={presetId}
            onChange={(e) => handlePresetChange(e.target.value as ClearingPresetId)}
            className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="CLASSIC_GRIDLOCK">Preset: Classic 4-Bank Gridlock Loop</option>
            <option value="INTERBANK_SIX">Preset: 6-Bank Global Clearing Cycle</option>
            <option value="LIQUIDITY_CRUNCH">Preset: Liquidity Crunch (LSM Deferral)</option>
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={() => downloadJson('clearing-scenario.json', scenario)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Scenario
          </button>

          <button
            type="button"
            onClick={() =>
              downloadJson('clearing-simulation-report.json', {
                exportedAt: new Date().toISOString(),
                scenario,
                metrics: sim.metrics,
                gridlock: sim.gridlock,
                multilateralPositions: sim.multilateralPositions,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Report
          </button>
        </div>
      </header>

      {importError && (
        <div className="mx-5 mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-200 flex items-center justify-between">
          <span>JSON Import Error: {importError}</span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="underline text-red-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Gridlock Detection & Resolution Banner */}
      <div className="mx-5 mt-3">
        <div
          className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            sim.gridlock.lsmStatus === 'NO_GRIDLOCK'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : sim.gridlock.lsmStatus === 'RESOLVED_BY_MULTILATERAL_OFFSET'
              ? 'bg-blue-500/10 border-blue-500/35 text-blue-200'
              : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {sim.gridlock.lsmStatus === 'NO_GRIDLOCK' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertOctagon className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <span>{sim.gridlock.resolutionSummary}</span>
          </div>
          {sim.gridlock.rtgsGridlockCycles.length > 0 && (
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-900/80 border border-slate-700 text-red-300">
              RTGS Deadlock Cycle: {sim.gridlock.rtgsGridlockCycles[0].join(' → ')} →{' '}
              {sim.gridlock.rtgsGridlockCycles[0][0]}
            </span>
          )}
        </div>
      </div>

      {/* Liquidity-Savings Metrics Strip */}
      <section className="px-5 py-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-[#0e1525] border border-slate-800/90 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">Gross Volume</div>
          <div className="text-lg font-semibold tabular-nums text-slate-100 mt-0.5">
            {fmtUsd(sim.metrics.totalGrossVolume)}
          </div>
          <div className="text-[10px] text-slate-500 tabular-nums">
            {sim.metrics.totalPaymentCount} instructions
          </div>
        </div>

        <div className="bg-[#0e1525] border border-slate-800/90 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">RTGS Settled</div>
          <div
            className={`text-lg font-semibold tabular-nums mt-0.5 ${
              sim.gridlock.rtgsDeadlocked ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            {fmtUsd(sim.metrics.rtgsSettledVolume)}
          </div>
          <div className="text-[10px] text-slate-500 tabular-nums">
            {sim.metrics.rtgsSettledCount}/{sim.metrics.totalPaymentCount} cleared
          </div>
        </div>

        <div className="bg-[#0e1525] border border-slate-800/90 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">RTGS Peak Liquidity</div>
          <div className="text-lg font-semibold tabular-nums text-amber-300 mt-0.5">
            {fmtUsd(sim.metrics.rtgsPeakLiquidityRequired)}
          </div>
          <div className="text-[10px] text-slate-500">Required to avoid gridlock</div>
        </div>

        <div className="bg-[#0e1525] border border-slate-800/90 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-slate-400">Bilateral Net Vol</div>
          <div className="text-lg font-semibold tabular-nums text-sky-300 mt-0.5">
            {fmtUsd(sim.metrics.bilateralNetVolume)}
          </div>
          <div className="text-[10px] text-sky-400/90 tabular-nums">
            {sim.metrics.bilateralLiquiditySavingsPct.toFixed(1)}% liquidity saved
          </div>
        </div>

        <div className="bg-[#0e1525] border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-300/90">Multilateral Net Vol</div>
          <div className="text-lg font-semibold tabular-nums text-emerald-400 mt-0.5">
            {fmtUsd(sim.metrics.multilateralNetVolume)}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {sim.metrics.multilateralTransferCount} CCP transfers
          </div>
        </div>

        <div className="bg-[#0e1525] border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-300/90">Multilateral Savings</div>
          <div className="text-lg font-semibold tabular-nums text-emerald-400 mt-0.5">
            {sim.metrics.multilateralLiquiditySavingsPct.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-400">vs. Gross Settlement</div>
        </div>
      </section>

      {/* Main Content Grid */}
      <main className="flex-1 px-5 pb-5 grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: SVG Flow Graph + Banks & Obligations Matrix */}
        <div className="xl:col-span-7 flex flex-col gap-4">
          <ObligationFlowGraph
            result={sim}
            mode={graphMode}
            onChangeMode={setGraphMode}
          />

          {/* Participating Banks Liquidity & Obligations Matrix */}
          <div className="bg-[#0e1525] border border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-[#0b101d]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMatrixTab('positions')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    matrixTab === 'positions'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Liquidity &amp; Net Positions
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixTab('matrix')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    matrixTab === 'matrix'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  N×N Obligations Matrix
                </button>
              </div>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                Edit opening liquidity ($M) to stress-test gridlock
              </span>
            </div>

            {matrixTab === 'positions' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/70 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Bank</th>
                      <th className="py-2.5 px-3 font-medium text-right">Opening Liq ($M)</th>
                      <th className="py-2.5 px-3 font-medium text-right">Gross Out</th>
                      <th className="py-2.5 px-3 font-medium text-right">Gross In</th>
                      <th className="py-2.5 px-3 font-medium text-right">Net Multilateral</th>
                      <th className="py-2.5 px-3 font-medium text-right">Post-CCP Bal</th>
                      <th className="py-2.5 px-3 font-medium text-right">RTGS Step Bal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 tabular-nums">
                    {sim.multilateralPositions.map((pos) => (
                      <tr key={pos.bankId} className="hover:bg-slate-900/40">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-100">{pos.bankId}</div>
                          <div className="text-[10px] text-slate-500">{pos.bic}</div>
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            step={5}
                            aria-label={`${pos.bankId} opening liquidity in millions`}
                            value={Math.round(pos.openingLiquidity / 1_000_000)}
                            onChange={(e) =>
                              handleUpdateBankLiquidity(
                                pos.bankId,
                                Math.max(0, Number(e.target.value)) * 1_000_000
                              )
                            }
                            className="w-20 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right text-slate-100 tabular-nums text-xs"
                          />
                        </td>
                        <td className="py-2 px-3 text-right text-slate-300">
                          {fmtUsd(pos.grossOutflow)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-300">
                          {fmtUsd(pos.grossInflow)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-semibold ${
                            pos.resolvedNetPosition > 0
                              ? 'text-emerald-400'
                              : pos.resolvedNetPosition < 0
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {pos.resolvedNetPosition > 0 ? '+' : ''}
                          {fmtUsd(pos.resolvedNetPosition)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-100 font-medium">
                          {fmtUsd(pos.postSettlementBalance)}
                        </td>
                        <td className="py-2 px-3 text-right text-sky-300">
                          {fmtUsd(sim.rtgsBalances[pos.bankId] ?? pos.openingLiquidity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto p-3">
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-2 px-2.5 text-left font-medium">From \ To</th>
                      {scenario.banks.map((b) => (
                        <th key={b.id} className="py-2 px-2.5 text-right font-semibold">
                          {b.id}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {scenario.banks.map((fromBank) => (
                      <tr key={fromBank.id}>
                        <td className="py-2 px-2.5 font-semibold text-slate-200">
                          {fromBank.id}
                        </td>
                        {scenario.banks.map((toBank) => {
                          const val = sim.matrix[fromBank.id]?.[toBank.id] ?? 0;
                          const isSelf = fromBank.id === toBank.id;
                          return (
                            <td
                              key={toBank.id}
                              className={`py-2 px-2.5 text-right ${
                                isSelf
                                  ? 'text-slate-700 bg-slate-900/40'
                                  : val > 0
                                  ? 'text-slate-100 font-medium'
                                  : 'text-slate-600'
                              }`}
                            >
                              {isSelf ? '—' : val > 0 ? fmtUsd(val) : '$0'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Step-by-Step Settlement Queue Simulator */}
        <div className="xl:col-span-5 bg-[#0e1525] border border-slate-800 rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 bg-[#0b101d] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Settlement Queue Simulator
              </h2>
              <p className="text-[11px] text-slate-400 tabular-nums">
                RTGS Step {sim.rtgsCurrentStep} of {sim.rtgsMaxSteps} · Compare Gross vs. CCP
              </p>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setRtgsStep(0);
                }}
                title="Reset to Step 0"
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setRtgsStep((s) => Math.max(0, s - 1));
                }}
                title="Step Back"
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <StepBack className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rtgsStep >= sim.rtgsMaxSteps) setRtgsStep(0);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setRtgsStep((s) => Math.min(sim.rtgsMaxSteps, s + 1));
                }}
                title="Step Forward"
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <StepForward className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setRtgsStep(sim.rtgsMaxSteps);
                }}
                title="Run All Steps"
                className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Queue Table */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70 max-h-[480px]">
            {sim.rtgsQueue.map((item, idx) => {
              const p = item.payment;
              const isDeferred = deferredSet.has(p.id);
              const isCurrent = idx === sim.rtgsCurrentStep - 1;

              return (
                <div
                  key={p.id}
                  className={`px-4 py-2.5 text-xs transition-colors ${
                    isCurrent ? 'bg-blue-950/30' : 'hover:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-400">{p.id}</span>
                      <span className="font-semibold text-slate-100">
                        {p.from} → {p.to}
                      </span>
                      {p.priority === 'URGENT' && (
                        <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 text-[9.5px] font-semibold">
                          URGENT
                        </span>
                      )}
                    </div>
                    <span className="font-semibold tabular-nums text-slate-100">
                      {fmtUsd(p.amount)}
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 truncate">{item.note}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          item.status === 'SETTLED'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : item.status === 'QUEUED_GRIDLOCK'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        RTGS: {item.status === 'QUEUED_GRIDLOCK' ? 'GRIDLOCKED' : item.status}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          isDeferred
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        CCP: {isDeferred ? 'DEFERRED (LSM)' : 'NETTED'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Payment Instruction Bar */}
          <form
            onSubmit={handleAddPayment}
            className="p-3 border-t border-slate-800 bg-[#0b101d] space-y-2"
          >
            <div className="text-[11px] font-semibold text-slate-300">
              Inject Interbank Payment Instruction
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              <select
                aria-label="Sender bank"
                value={newFrom}
                onChange={(e) => setNewFrom(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100"
              >
                {scenario.banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id}
                  </option>
                ))}
              </select>
              <select
                aria-label="Receiver bank"
                value={newTo}
                onChange={(e) => setNewTo(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100"
              >
                {scenario.banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1000}
                step={1000000}
                aria-label="Payment amount"
                value={newAmt}
                onChange={(e) => setNewAmt(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 tabular-nums"
              />
              <select
                aria-label="Priority"
                value={newPriority}
                onChange={(e) =>
                  setNewPriority(e.target.value as 'URGENT' | 'NORMAL')
                }
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="NORMAL">NORMAL</option>
                <option value="URGENT">URGENT</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white px-2 py-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

export default App;
