export interface BankAccount {
  id: string;
  name: string;
  bic: string;
  openingLiquidity: number;
}

export interface PaymentInstruction {
  id: string;
  from: string;
  to: string;
  amount: number;
  priority: 'URGENT' | 'NORMAL';
  reference: string;
}

export interface ClearingScenario {
  name: string;
  description: string;
  currency: string;
  banks: BankAccount[];
  payments: PaymentInstruction[];
}

export type RtgsPaymentStatus = 'PENDING' | 'SETTLED' | 'QUEUED_GRIDLOCK';

export interface RtgsQueueItem {
  payment: PaymentInstruction;
  status: RtgsPaymentStatus;
  settledAtStep: number | null;
  note: string;
}

export interface BilateralNetEdge {
  from: string;
  to: string;
  grossForward: number;
  grossReverse: number;
  netAmount: number;
  settled: boolean;
}

export interface MultilateralBankPosition {
  bankId: string;
  name: string;
  bic: string;
  openingLiquidity: number;
  grossOutflow: number;
  grossInflow: number;
  netPosition: number; // + = Net Creditor (receives from CCP), - = Net Debtor (pays CCP)
  resolvedGrossOutflow: number;
  resolvedGrossInflow: number;
  resolvedNetPosition: number;
  postSettlementBalance: number;
  lsmShortfallBeforeResolution: number;
}

export interface GridlockReport {
  rtgsDeadlocked: boolean;
  rtgsGridlockCycles: string[][];
  rtgsBlockedCount: number;
  rtgsBlockedVolume: number;
  lsmStatus:
    | 'NO_GRIDLOCK'
    | 'RESOLVED_BY_MULTILATERAL_OFFSET'
    | 'RESOLVED_WITH_LSM_DEFERRAL';
  deferredPaymentIds: string[];
  deferredVolume: number;
  resolutionSummary: string;
}

export interface NettingMetrics {
  totalGrossVolume: number;
  totalPaymentCount: number;
  rtgsSettledVolume: number;
  rtgsSettledCount: number;
  rtgsPeakLiquidityRequired: number;
  bilateralNetVolume: number;
  bilateralTransferCount: number;
  bilateralLiquiditySavingsPct: number;
  multilateralNetVolume: number;
  multilateralTransferCount: number;
  multilateralLiquiditySavingsPct: number;
}

export interface NettingSimulationResult {
  scenario: ClearingScenario;
  matrix: Record<string, Record<string, number>>;
  rtgsQueue: RtgsQueueItem[];
  rtgsBalances: Record<string, number>;
  rtgsCurrentStep: number;
  rtgsMaxSteps: number;
  bilateralEdges: BilateralNetEdge[];
  multilateralPositions: MultilateralBankPosition[];
  gridlock: GridlockReport;
  metrics: NettingMetrics;
}

function findDirectedCycles(
  bankIds: string[],
  edges: Array<{ from: string; to: string }>
): string[][] {
  const adj = new Map<string, string[]>();
  const sorted = [...bankIds].sort();
  for (const id of sorted) adj.set(id, []);
  for (const e of edges) {
    const list = adj.get(e.from);
    if (list && !list.includes(e.to)) list.push(e.to);
  }
  for (const list of adj.values()) list.sort();

  const cycles: string[][] = [];
  const seen = new Set<string>();

  for (const start of sorted) {
    const path = [start];
    const inPath = new Set([start]);

    const dfs = (curr: string) => {
      for (const nxt of adj.get(curr) ?? []) {
        if (nxt < start) continue;
        if (nxt === start && path.length >= 2) {
          const key = path.join('->');
          if (!seen.has(key)) {
            seen.add(key);
            cycles.push([...path]);
          }
          continue;
        }
        if (!inPath.has(nxt) && path.length < 6) {
          inPath.add(nxt);
          path.push(nxt);
          dfs(nxt);
          path.pop();
          inPath.delete(nxt);
        }
      }
    };
    dfs(start);
  }

  return cycles;
}

export function simulateClearinghouse(
  scenario: ClearingScenario,
  rtgsStepLimit?: number
): NettingSimulationResult {
  const bankIds = scenario.banks.map((b) => b.id);
  const bankMap = new Map(scenario.banks.map((b) => [b.id, b]));

  // 1. Gross Obligations Matrix
  const matrix: Record<string, Record<string, number>> = {};
  for (const from of bankIds) {
    matrix[from] = {};
    for (const to of bankIds) {
      matrix[from][to] = 0;
    }
  }
  for (const p of scenario.payments) {
    if (matrix[p.from] && p.to in matrix[p.from]) {
      matrix[p.from][p.to] += p.amount;
    }
  }

  const totalGrossVolume = scenario.payments.reduce((s, p) => s + p.amount, 0);

  // 2. RTGS Step-by-Step Queue Simulation (with Liquidity Queue Retry)
  const rtgsBalances: Record<string, number> = {};
  const minBalanceSeen: Record<string, number> = {};
  for (const b of scenario.banks) {
    rtgsBalances[b.id] = b.openingLiquidity;
    minBalanceSeen[b.id] = b.openingLiquidity;
  }

  const queueItems: RtgsQueueItem[] = scenario.payments.map((p) => ({
    payment: p,
    status: 'PENDING',
    settledAtStep: null,
    note: 'Awaiting RTGS liquidity check',
  }));

  const maxSteps = scenario.payments.length;
  const targetStep =
    rtgsStepLimit === undefined ? maxSteps : Math.max(0, Math.min(maxSteps, rtgsStepLimit));

  // Process instructions up to targetStep, retrying previously queued items whenever liquidity frees up
  let processedPointer = 0;
  for (let step = 1; step <= targetStep; step++) {
    const item = queueItems[processedPointer];
    processedPointer += 1;
    if (!item) break;

    const { from, to, amount } = item.payment;
    if ((rtgsBalances[from] ?? 0) >= amount) {
      rtgsBalances[from] -= amount;
      rtgsBalances[to] = (rtgsBalances[to] ?? 0) + amount;
      minBalanceSeen[from] = Math.min(minBalanceSeen[from], rtgsBalances[from]);
      item.status = 'SETTLED';
      item.settledAtStep = step;
      item.note = `Settled in RTGS at step ${step}`;

      // Retry any previously queued items in FIFO order
      let progress = true;
      while (progress) {
        progress = false;
        for (let q = 0; q < processedPointer; q++) {
          const qItem = queueItems[q];
          if (qItem.status === 'QUEUED_GRIDLOCK') {
            const qp = qItem.payment;
            if ((rtgsBalances[qp.from] ?? 0) >= qp.amount) {
              rtgsBalances[qp.from] -= qp.amount;
              rtgsBalances[qp.to] = (rtgsBalances[qp.to] ?? 0) + qp.amount;
              minBalanceSeen[qp.from] = Math.min(minBalanceSeen[from], rtgsBalances[qp.from]);
              qItem.status = 'SETTLED';
              qItem.settledAtStep = step;
              qItem.note = `Released from queue at step ${step}`;
              progress = true;
            }
          }
        }
      }
    } else {
      item.status = 'QUEUED_GRIDLOCK';
      item.note = `Insufficient liquidity ($${Math.round(rtgsBalances[from] ?? 0).toLocaleString()} < $${Math.round(amount).toLocaleString()})`;
    }
  }

  // Run full RTGS pass (for metrics & deadlock detection regardless of current UI step)
  const fullRtgsBalances: Record<string, number> = {};
  for (const b of scenario.banks) fullRtgsBalances[b.id] = b.openingLiquidity;
  const fullSettled = new Set<string>();
  let fullProgress = true;
  while (fullProgress) {
    fullProgress = false;
    for (const p of scenario.payments) {
      if (fullSettled.has(p.id)) continue;
      if ((fullRtgsBalances[p.from] ?? 0) >= p.amount) {
        fullRtgsBalances[p.from] -= p.amount;
        fullRtgsBalances[p.to] = (fullRtgsBalances[p.to] ?? 0) + p.amount;
        fullSettled.add(p.id);
        fullProgress = true;
      }
    }
  }

  const rtgsBlockedPayments = scenario.payments.filter((p) => !fullSettled.has(p.id));
  const rtgsBlockedVolume = rtgsBlockedPayments.reduce((s, p) => s + p.amount, 0);
  const rtgsSettledVolume = totalGrossVolume - rtgsBlockedVolume;
  const rtgsGridlockCycles = findDirectedCycles(
    bankIds,
    rtgsBlockedPayments.map((p) => ({ from: p.from, to: p.to }))
  );

  // Peak liquidity required to settle ALL payments in RTGS without gridlock (sum of max intraday deficits)
  const simIntraday: Record<string, number> = {};
  const minIntraday: Record<string, number> = {};
  for (const b of scenario.banks) {
    simIntraday[b.id] = 0;
    minIntraday[b.id] = 0;
  }
  for (const p of scenario.payments) {
    simIntraday[p.from] = (simIntraday[p.from] ?? 0) - p.amount;
    minIntraday[p.from] = Math.min(minIntraday[p.from], simIntraday[p.from]);
    simIntraday[p.to] = (simIntraday[p.to] ?? 0) + p.amount;
  }
  const rtgsPeakLiquidityRequired = Object.values(minIntraday).reduce(
    (sum, minBal) => sum + Math.abs(Math.min(0, minBal)),
    0
  );

  // 3. Bilateral Netting
  const bilateralEdges: BilateralNetEdge[] = [];
  let bilateralNetVolume = 0;
  const bilatBalances: Record<string, number> = {};
  for (const b of scenario.banks) bilatBalances[b.id] = b.openingLiquidity;

  for (let i = 0; i < bankIds.length; i++) {
    for (let j = i + 1; j < bankIds.length; j++) {
      const a = bankIds[i];
      const b = bankIds[j];
      const ab = matrix[a]?.[b] ?? 0;
      const ba = matrix[b]?.[a] ?? 0;
      if (ab === 0 && ba === 0) continue;

      const from = ab >= ba ? a : b;
      const to = ab >= ba ? b : a;
      const netAmount = Math.abs(ab - ba);

      if (netAmount > 0) {
        bilateralNetVolume += netAmount;
        const canSettle = (bilatBalances[from] ?? 0) >= netAmount;
        if (canSettle) {
          bilatBalances[from] -= netAmount;
          bilatBalances[to] += netAmount;
        }
        bilateralEdges.push({
          from,
          to,
          grossForward: Math.max(ab, ba),
          grossReverse: Math.min(ab, ba),
          netAmount,
          settled: canSettle,
        });
      }
    }
  }

  // 4. Multilateral Netting + Gridlock Resolution (LSM)
  const grossOut: Record<string, number> = {};
  const grossIn: Record<string, number> = {};
  for (const id of bankIds) {
    grossOut[id] = 0;
    grossIn[id] = 0;
  }
  for (const p of scenario.payments) {
    grossOut[p.from] = (grossOut[p.from] ?? 0) + p.amount;
    grossIn[p.to] = (grossIn[p.to] ?? 0) + p.amount;
  }

  // Iterative LSM deferral if any bank's net debit exceeds its opening liquidity
  const activePayments = [...scenario.payments];
  const deferredPaymentIds: string[] = [];

  const computeNetPositions = (pmts: PaymentInstruction[]) => {
    const outM: Record<string, number> = {};
    const inM: Record<string, number> = {};
    for (const id of bankIds) {
      outM[id] = 0;
      inM[id] = 0;
    }
    for (const p of pmts) {
      outM[p.from] += p.amount;
      inM[p.to] += p.amount;
    }
    const netM: Record<string, number> = {};
    for (const id of bankIds) {
      netM[id] = inM[id] - outM[id];
    }
    return { outM, inM, netM };
  };

  let guard = 0;
  while (guard++ < scenario.payments.length + 2) {
    const { netM } = computeNetPositions(activePayments);
    // Find worst net debtor exceeding opening liquidity
    let worstBank: string | null = null;
    let worstShortfall = 0;
    for (const id of bankIds) {
      const opening = bankMap.get(id)?.openingLiquidity ?? 0;
      const deficit = -netM[id];
      if (deficit > opening + 1e-6) {
        const shortfall = deficit - opening;
        if (shortfall > worstShortfall) {
          worstShortfall = shortfall;
          worstBank = id;
        }
      }
    }
    if (!worstBank) break;

    // Defer a NORMAL priority (or smallest/last) outbound payment from worstBank
    const candidates = activePayments
      .filter((p) => p.from === worstBank)
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority === 'NORMAL' ? -1 : 1;
        return a.amount - b.amount;
      });

    if (candidates.length === 0) break;
    const toDefer = candidates[0];
    const idx = activePayments.findIndex((p) => p.id === toDefer.id);
    if (idx !== -1) {
      activePayments.splice(idx, 1);
      deferredPaymentIds.push(toDefer.id);
    }
  }

  const resolved = computeNetPositions(activePayments);
  const multilateralPositions: MultilateralBankPosition[] = scenario.banks.map((b) => {
    const netPos = grossIn[b.id] - grossOut[b.id];
    const resNet = resolved.netM[b.id];
    const shortfall = Math.max(0, -netPos - b.openingLiquidity);
    return {
      bankId: b.id,
      name: b.name,
      bic: b.bic,
      openingLiquidity: b.openingLiquidity,
      grossOutflow: grossOut[b.id],
      grossInflow: grossIn[b.id],
      netPosition: netPos,
      resolvedGrossOutflow: resolved.outM[b.id],
      resolvedGrossInflow: resolved.inM[b.id],
      resolvedNetPosition: resNet,
      postSettlementBalance: b.openingLiquidity + resNet,
      lsmShortfallBeforeResolution: shortfall,
    };
  });

  const multilateralNetVolume = multilateralPositions.reduce(
    (s, p) => s + (p.resolvedNetPosition > 0 ? p.resolvedNetPosition : 0),
    0
  );
  const multilateralTransferCount = multilateralPositions.filter(
    (p) => Math.abs(p.resolvedNetPosition) > 0.01
  ).length;

  const deferredVolume = scenario.payments
    .filter((p) => deferredPaymentIds.includes(p.id))
    .reduce((s, p) => s + p.amount, 0);

  let lsmStatus: GridlockReport['lsmStatus'] = 'NO_GRIDLOCK';
  let resolutionSummary = 'All payments clear cleanly under both RTGS and Multilateral Netting.';
  if (deferredPaymentIds.length > 0) {
    lsmStatus = 'RESOLVED_WITH_LSM_DEFERRAL';
    resolutionSummary = `RTGS blocked ${rtgsBlockedPayments.length} payment(s). Multilateral CCP netting + LSM deferred ${deferredPaymentIds.length} excess debit instruction(s) ($${Math.round(deferredVolume).toLocaleString()}) so all remaining obligations settle.`;
  } else if (rtgsBlockedPayments.length > 0) {
    lsmStatus = 'RESOLVED_BY_MULTILATERAL_OFFSET';
    resolutionSummary = `RTGS deadlocked on ${rtgsBlockedPayments.length} payment(s) ($${Math.round(rtgsBlockedVolume).toLocaleString()}). Multilateral CCP offset resolved 100% of gridlock with zero deferred payments.`;
  }

  const bilateralLiquiditySavingsPct =
    totalGrossVolume > 0
      ? Math.max(0, ((totalGrossVolume - bilateralNetVolume) / totalGrossVolume) * 100)
      : 0;
  const multilateralLiquiditySavingsPct =
    totalGrossVolume > 0
      ? Math.max(0, ((totalGrossVolume - multilateralNetVolume) / totalGrossVolume) * 100)
      : 0;

  return {
    scenario,
    matrix,
    rtgsQueue: queueItems,
    rtgsBalances,
    rtgsCurrentStep: targetStep,
    rtgsMaxSteps: maxSteps,
    bilateralEdges,
    multilateralPositions,
    gridlock: {
      rtgsDeadlocked: rtgsBlockedPayments.length > 0,
      rtgsGridlockCycles,
      rtgsBlockedCount: rtgsBlockedPayments.length,
      rtgsBlockedVolume,
      lsmStatus,
      deferredPaymentIds,
      deferredVolume,
      resolutionSummary,
    },
    metrics: {
      totalGrossVolume,
      totalPaymentCount: scenario.payments.length,
      rtgsSettledVolume,
      rtgsSettledCount: fullSettled.size,
      rtgsPeakLiquidityRequired,
      bilateralNetVolume,
      bilateralTransferCount: bilateralEdges.length,
      bilateralLiquiditySavingsPct,
      multilateralNetVolume,
      multilateralTransferCount,
      multilateralLiquiditySavingsPct,
    },
  };
}

// =========================================================================
// PRESET SCENARIOS & JSON VALIDATION
// =========================================================================

export type ClearingPresetId = 'CLASSIC_GRIDLOCK' | 'INTERBANK_SIX' | 'LIQUIDITY_CRUNCH';

export const PRESET_SCENARIOS: Record<ClearingPresetId, ClearingScenario> = {
  CLASSIC_GRIDLOCK: {
    name: 'Classic 4-Bank Gridlock Loop',
    description:
      'Four clearing banks hold low opening liquidity while owing each other $120M–$150M in a circular dependency. RTGS deadlocks immediately; Multilateral Netting resolves 100% of obligations.',
    currency: 'USD',
    banks: [
      { id: 'JPM', name: 'JPMorgan Chase', bic: 'CHASUS33', openingLiquidity: 25000000 },
      { id: 'CITI', name: 'Citibank N.A.', bic: 'CITIUS33', openingLiquidity: 20000000 },
      { id: 'BAC', name: 'Bank of America', bic: 'BOFAUS3N', openingLiquidity: 18000000 },
      { id: 'WFC', name: 'Wells Fargo', bic: 'WFBIUS6S', openingLiquidity: 22000000 },
    ],
    payments: [
      { id: 'PMT-01', from: 'JPM', to: 'CITI', amount: 140000000, priority: 'URGENT', reference: 'FX-SWAP-901' },
      { id: 'PMT-02', from: 'CITI', to: 'BAC', amount: 135000000, priority: 'URGENT', reference: 'TREASURY-204' },
      { id: 'PMT-03', from: 'BAC', to: 'WFC', amount: 130000000, priority: 'NORMAL', reference: 'REPO-LEG-11' },
      { id: 'PMT-04', from: 'WFC', to: 'JPM', amount: 125000000, priority: 'URGENT', reference: 'CLS-SETTLE-8' },
      { id: 'PMT-05', from: 'JPM', to: 'BAC', amount: 45000000, priority: 'NORMAL', reference: 'CORP-BATCH-1' },
      { id: 'PMT-06', from: 'BAC', to: 'JPM', amount: 52000000, priority: 'NORMAL', reference: 'CORP-BATCH-2' },
      { id: 'PMT-07', from: 'CITI', to: 'WFC', amount: 30000000, priority: 'NORMAL', reference: 'CUSTODY-77' },
      { id: 'PMT-08', from: 'WFC', to: 'CITI', amount: 28000000, priority: 'NORMAL', reference: 'CUSTODY-78' },
    ],
  },
  INTERBANK_SIX: {
    name: '6-Bank Global Clearing Cycle',
    description:
      'High-volume multi-currency-equivalent USD clearing cycle across six global systemically important banks (G-SIBs) demonstrating 80%+ multilateral liquidity savings.',
    currency: 'USD',
    banks: [
      { id: 'JPM', name: 'JPMorgan Chase', bic: 'CHASUS33', openingLiquidity: 65000000 },
      { id: 'GS', name: 'Goldman Sachs', bic: 'GOLDUS33', openingLiquidity: 50000000 },
      { id: 'MS', name: 'Morgan Stanley', bic: 'MSNYUS33', openingLiquidity: 45000000 },
      { id: 'HSBC', name: 'HSBC Bank USA', bic: 'MRMDUS33', openingLiquidity: 55000000 },
      { id: 'DB', name: 'Deutsche Bank NY', bic: 'DEUTUS33', openingLiquidity: 40000000 },
      { id: 'BARC', name: 'Barclays NY', bic: 'BARCUS33', openingLiquidity: 45000000 },
    ],
    payments: [
      { id: 'PMT-101', from: 'JPM', to: 'GS', amount: 95000000, priority: 'URGENT', reference: 'DVP-881' },
      { id: 'PMT-102', from: 'GS', to: 'MS', amount: 88000000, priority: 'URGENT', reference: 'DVP-882' },
      { id: 'PMT-103', from: 'MS', to: 'HSBC', amount: 92000000, priority: 'NORMAL', reference: 'SWAP-12' },
      { id: 'PMT-104', from: 'HSBC', to: 'DB', amount: 85000000, priority: 'NORMAL', reference: 'SWAP-13' },
      { id: 'PMT-105', from: 'DB', to: 'BARC', amount: 78000000, priority: 'URGENT', reference: 'EUR-USD-9' },
      { id: 'PMT-106', from: 'BARC', to: 'JPM', amount: 82000000, priority: 'URGENT', reference: 'GBP-USD-4' },
      { id: 'PMT-107', from: 'JPM', to: 'HSBC', amount: 40000000, priority: 'NORMAL', reference: 'CORP-41' },
      { id: 'PMT-108', from: 'HSBC', to: 'JPM', amount: 35000000, priority: 'NORMAL', reference: 'CORP-42' },
      { id: 'PMT-109', from: 'GS', to: 'BARC', amount: 48000000, priority: 'NORMAL', reference: 'PRIME-19' },
      { id: 'PMT-110', from: 'BARC', to: 'GS', amount: 42000000, priority: 'NORMAL', reference: 'PRIME-20' },
      { id: 'PMT-111', from: 'MS', to: 'DB', amount: 33000000, priority: 'NORMAL', reference: 'MARGIN-5' },
      { id: 'PMT-112', from: 'DB', to: 'MS', amount: 29000000, priority: 'NORMAL', reference: 'MARGIN-6' },
    ],
  },
  LIQUIDITY_CRUNCH: {
    name: 'Intraday Liquidity Crunch (LSM Deferral)',
    description:
      'Stress test where one participant (DB) has a net debit exceeding its opening liquidity, triggering LSM partial deferral so the remaining clearinghouse settles without systemic freeze.',
    currency: 'USD',
    banks: [
      { id: 'JPM', name: 'JPMorgan Chase', bic: 'CHASUS33', openingLiquidity: 50000000 },
      { id: 'CITI', name: 'Citibank N.A.', bic: 'CITIUS33', openingLiquidity: 40000000 },
      { id: 'DB', name: 'Deutsche Bank NY', bic: 'DEUTUS33', openingLiquidity: 15000000 },
      { id: 'UBS', name: 'UBS AG Stamford', bic: 'UBSWUS33', openingLiquidity: 35000000 },
    ],
    payments: [
      { id: 'PMT-201', from: 'DB', to: 'JPM', amount: 42000000, priority: 'URGENT', reference: 'MARGIN-CALL-1' },
      { id: 'PMT-202', from: 'DB', to: 'CITI', amount: 28000000, priority: 'NORMAL', reference: 'COUPON-88' },
      { id: 'PMT-203', from: 'JPM', to: 'UBS', amount: 60000000, priority: 'URGENT', reference: 'FX-FWD-10' },
      { id: 'PMT-204', from: 'UBS', to: 'CITI', amount: 55000000, priority: 'NORMAL', reference: 'REPO-55' },
      { id: 'PMT-205', from: 'CITI', to: 'JPM', amount: 50000000, priority: 'URGENT', reference: 'FEDWIRE-7' },
      { id: 'PMT-206', from: 'JPM', to: 'DB', amount: 22000000, priority: 'NORMAL', reference: 'TRADE-FIN-3' },
    ],
  },
};

export function parseScenarioJson(raw: string): { scenario?: ClearingScenario; error?: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<ClearingScenario>;
    if (!parsed || !Array.isArray(parsed.banks) || !Array.isArray(parsed.payments)) {
      return { error: 'Invalid JSON: must include "banks" and "payments" arrays.' };
    }
    if (parsed.banks.length < 2) {
      return { error: 'Scenario must include at least 2 participating banks.' };
    }
    const banks: BankAccount[] = parsed.banks.map((b, i) => ({
      id: String(b.id || `BANK-${i + 1}`),
      name: String(b.name || b.id || `Bank ${i + 1}`),
      bic: String(b.bic || 'BANKUS33'),
      openingLiquidity: Math.max(0, Number(b.openingLiquidity) || 0),
    }));
    const validIds = new Set(banks.map((b) => b.id));
    const payments: PaymentInstruction[] = parsed.payments
      .filter((p) => validIds.has(String(p.from)) && validIds.has(String(p.to)) && Number(p.amount) > 0)
      .map((p, i) => ({
        id: String(p.id || `PMT-${i + 1}`),
        from: String(p.from),
        to: String(p.to),
        amount: Number(p.amount),
        priority: p.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
        reference: String(p.reference || `REF-${i + 1}`),
      }));

    return {
      scenario: {
        name: String(parsed.name || 'Imported Clearing Scenario'),
        description: String(parsed.description || 'Custom JSON clearinghouse scenario'),
        currency: String(parsed.currency || 'USD'),
        banks,
        payments,
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to parse JSON.' };
  }
}
