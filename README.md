# Payment Clearinghouse & Multilateral Netting Simulator

Client-side interbank settlement simulator comparing Real-Time Gross Settlement (RTGS), Bilateral Netting, and Multilateral Central Counterparty (CCP) Netting with gridlock detection and Liquidity-Saving Mechanism (LSM) resolution.

## Features

- **Interbank Settlement Engine (`src/engine/nettingEngine.ts`)**:
  - **Gross Settlement (RTGS)**: Step-by-step FIFO liquidity queue with deadlock detection and peak intraday liquidity tracking.
  - **Bilateral Netting**: Pairwise obligation offsetting across participating banks.
  - **Multilateral CCP Netting & LSM Gridlock Resolution**: Net position calculation, DFS cycle detection for RTGS deadlocks, and iterative LSM deferral when a net debtor exceeds opening liquidity.
- **Interactive Visualization & Matrix**:
  - SVG Obligation Flow Topology switching between Gross (RTGS), Bilateral Net, and Multilateral CCP hub-and-spoke views.
  - Editable opening liquidity & net positions table alongside an N×N gross obligations matrix (`tabular-nums`).
  - Step-by-step RTGS queue simulator (Play/Pause/Step/Reset), live instruction injection, and JSON scenario import/export.

## Development & Build

```bash
npm install
npm run dev
npm run build
```
