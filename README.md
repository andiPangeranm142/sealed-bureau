# SealedBureau

Credit checks without seeing the credit.

SealedBureau is a cross lender credit bureau for the BNB Chain Privacy Hackathon, Zama track, Confidential Onchain Finance. It runs on BSC testnet, chain 97, with amounts encrypted under Zama fully homomorphic encryption.

- App website: https://sealed-bureau.pages.dev
- Codebase: https://github.com/andiPangeranm142/sealed-bureau

The app is an installable PWA. On iPhone, open it in Safari, tap Share, then Add to Home Screen. The shell and static assets are cached for fast repeat visits. Credit checks and proof reads always go to the live chain, never to the cache.

## Problem

A borrower can take loans from several lenders at once. Each lender sees only its own loan, so no single lender can tell whether the borrower is already stretched across the market. That blind spot is where double borrowing and quiet over borrowing grow.

A shared credit bureau fixes the blind spot and creates a new problem. If every lender can read a borrower's total debt, cashflow, and exposure at rival lenders, the bureau becomes a surveillance tool and a competitive leak. Lenders will not report into it, and borrowers will not consent to it.

## Solution

Lenders report borrower exposure as ciphertext. The contract keeps an encrypted aggregate of total debt across all lenders and an encrypted global limit set at six times the borrower's attested monthly cashflow. When a lender requests a credit check, the contract rounds the proposed amount down to a whole 1,000 cUSDT bucket and tests it against the remaining limit and current band on ciphertext and returns an approved flag and a utilization band from 1 to 4. Only the requesting lender can decrypt that decision and band.

The lender learns enough to decide. The lender does not learn the borrower's total debt, cashflow, global limit, remaining limit, or exposure at any other lender. It can decrypt its own stored exposure, its own approved flag, and its own band snapshot. The borrower can decrypt its own aggregate credit file, meaning global limit, remaining limit, total debt, repaid total, band, and health, but not the per lender split and not the cashflow handle itself. An auditor receives derived band and health handles only, never amount handles. The full grant table, read from the contract ACL calls, is in ARCHITECTURE.md and PRIVACY-EVIDENCE.md.

The four step flow:

1. Bond and attest. Attestors and lenders lock a 0.01 tBNB bond before attestations and credit checks count. A registered attestor signs an attestation over the borrower's encrypted monthly cashflow handle, with a nonce that blocks replay. The contract derives the encrypted global limit.
2. Report. Each lender reports its exposure as ciphertext. A later report from the same lender replaces its earlier figure in the encrypted aggregate.
3. Check. A lender requests a check for an encrypted proposed amount and decrypts only the approved flag and the band snapshot.
4. Disburse and repay. An approved decision executes a disbursement of mock confidential USDT to the borrower and records the new exposure. Repayment reduces the encrypted debt, and a later check shows the lower band.

## Ready now and proof

Facts below are checked facts from the spike, the mock test run, and one full product flow on BSC testnet. The full evidence record is `deployments.json`.

| Item | Status | Proof |
| --- | --- | --- |
| Zama path on BSC testnet, chain 97 | Proven in a technical spike | Spike contract 0x2e6e6c2ac0c4ca12dcb4d39dcb01be9bd45ac5de |
| Relayer encryption | Proven in the spike | Encryption took 24 to 32 seconds |
| Band computed on ciphertext | Proven in the spike | Band decrypted to the correct value |
| Official Zama configuration on chain 97 | Live | Configuration verified live on chain 97 during the spike |
| Frontend key verification | Known dependency | Frontend must use a Sepolia client for key verification |
| SealedBureau contract on BSC testnet | Live | `0x63dca947f287075f7c49453d953cfca205600337` deploy tx `0x187a7be2858b73bdb555876ccd4cc88c7fed7fb051025b9b0a393f32a2651cd1` |
| ConfidentialUSDT mock on BSC testnet | Live | `0x73d818fec545720ffaebfc42327baac4519eb31f` deploy tx `0x9463aa0afb1bc01af2fe7e8a3ac06bcacd247e96462ef8553addf7175a9e331c` |
| Cashflow attestation accepted, borrower limit decrypted as 60,000 USDT, band 1 | Proven on testnet | tx `0x55c1d8a3c9576d2c401f125b64c0962f3ebbd883485c1d2df326bfc9f6b8c674` |
| Second lender exposure report, total debt across lenders sealed | Proven on testnet | tx `0xc0d05391536ae64791b0aa60630d30375b0e2fab7e958f41be8c30ca6d0c03ce` |
| Credit check approved for lender one, declined for lender two after total debt reached 55,000 of a 60,000 limit | Proven on testnet | approve tx `0x7e8f1ff8e1567a5715eef70e10fd193944b44632b81024d1126fc1d6504ae79b`, decline tx `0x74988f77896f32cd864d9157bf21feba56d2e61b59787a73a258dbdefef80061` |
| Disbursement of 20,000 cUSDT mock, borrower balance decrypted as 20,000 | Proven on testnet | tx `0x83d13f7c96423c8cb5cb0aa6e8946dbffabb90895b56611775ff1864ef937ae7` |
| Repayment of 20,000 cUSDT mock on the deployed contract, total debt decrypted 55,000 before and 35,000 after, remaining limit 5,000 before and 25,000 after, band 3 both times | Proven on testnet | tx `0xc3203c6a2f920567859035947bbcad2d3019f6edd0d7da2beac3b200171d1e1e`; the earlier deployment also proved a 15,000 repayment, tx `0x5198567292d6205efa6d6c5470850dbae3b96dc3737e15257b8b38cde8f10076` |
| Headroom restored after repayment, the same 10,000 request declined before repayment approved after | Proven on testnet | tx `0xa557364e2fbebd4beaf2c5caecb3afb192ca82c89f400ef22696378441d5add8` |
| Anti probing gate, immediate varied amount check rejected on chain, public gate counters | Proven on testnet and in mock tests | `getCheckGate` counters in `deployments.json`; cooldown, window cap, and bucket granularity in `test/SealedBureau.ts` |
| Contract tests | 10 passing, 0 failing, mock FHE | `npm test` in the project root |
| App website | Live | https://sealed-bureau.pages.dev |
| Judge proof room | Live in app | Proof tab re-reads twelve receipts, both contract code objects, and decision count from chain 97 RPC with no wallet |
| Sealed archive walk | Live in app | Scrolling walks through the archive: sealed doors open room by room for Proof, Lender, Borrower, Auditor and Attestor, each ending in the working panel. Zama yellow and black carry the identity, the wax seal marks stamps. A hamburger menu reaches every room, the demo video and the documentation |

## Feature status

Status words mean exactly this: working means checked end to end, partial means built or proven in part with a named gap, not yet means not built or not checked.

| Feature | Status | Note |
| --- | --- | --- |
| Encrypted input through the relayer on chain 97 | Working | Proven in the spike, 24 to 32 seconds |
| Band computation on ciphertext with correct decryption | Working | Proven in the spike |
| Lender, attestor, and borrower registry | Working | Registered on the deployed contract during the proven flow |
| Signed cashflow attestation with nonce anti replay | Working | Accepted on testnet, fake signature and replay rejected in mock tests |
| Encrypted exposure reporting with per lender replacement | Working | Second lender report accepted on testnet, replacement proven in mock tests |
| Encrypted total debt aggregate across lenders | Working | Aggregate drove the declined check on testnet without revealing either exposure |
| Credit check decision and band for the requesting lender | Working | Approved true band 1, then declined false band 3, both decrypted by the requesting lender only |
| Disbursement of mock confidential USDT | Working | 20,000 cUSDT mock moved, borrower balance decrypted as 20,000 |
| Repayment reducing encrypted debt | Working | Proven on the deployed contract, total debt and remaining limit decrypted before and after |
| Anti probing rate limit, cooldown, and approval buckets | Working | Three checks per lender and borrower each hour, one minute spacing, decisions in whole 1,000 cUSDT buckets, proven in mock tests and by an on chain cooldown rejection |
| Auditor band and health handles | Working | Auditor decrypted derived band 3 and health true on testnet, amount handles denied in mock tests |
| Frontend with named encrypted and pending states | Working | Live at sealed-bureau.pages.dev with COOP and COEP headers. A browser harness against the live page connected a testnet wallet, read the lender role from chain, sent a faucet transaction, and decrypted an approved decision and band. Network transport in that harness was bridged through Node because the test VM browser cannot egress HTTPS directly, so decryption from a physical phone browser remains a separate manual check |
| App website | Working | Live at https://sealed-bureau.pages.dev |
| Judge proof room and lender starter | Working | Proof tab verifies twelve recorded receipts live by status and exact gas, states the decryption boundary, counts the adversary view across 19 bureau events, none carrying a credit amount, band, or verdict, with bond and slash amounts public by design and the probing gate, and gives a copyable viem lender starter |
| Settlement in the official Zama ERC-7984 cUSDCMock | Proven on testnet | Parallel bureau `0x34b527b6070eaf5b2f153e216b0e9188cc2c90da` against official token `0xbD875FBC6048461f703691793049Da082CeF9e78`: wrap tx `0x7c4db4881591f84edcc4c6e9b9c60235fde3e6e5a89a3016b39fa0e2e2eefb8c`, disbursement of 20,000 tx `0xeca80668f8b044b038525ce4070c79417ca78ff1b49d557e1706d55a291b3d69` with borrower official balance decrypted as 20,000, repayment of 5,000 tx `0x33728fa07be875013cf1557b53fc8d5e0d089bfd396cb0751f0a79808345643e` with total debt decrypted as 15,000. Evidence in `official-settlement.json`, rerun with `node scripts/prove-official-settlement.mjs` |
| Bonded governance with slashing | Proven on testnet | Parallel bureau `0x68c09f92cc54627ad1209ab54d28035fda292032`: attestor and lender bonds of 0.01 tBNB, unbonded attestations revert, exposure recorded from the official cUSDCMock settlement transfer itself, and a challenged false attestation slashed to zero with the attestor deregistered, tx `0xf2adb6ccd7bda7214a521676e0c7bb41af00ae56015d9f2b09740b7446dc176f`. Evidence in `governance-proof.json`, rerun with `node scripts/prove-governance.mjs` |
| X post and video pitch | Working | X post https://x.com/aeronnnnnnn_/status/2136391616428679374 and video pitch (2 minutes 22 seconds) https://www.youtube.com/watch?v=jPq87B_kjRE |
| Outside operator test | Done 25 December 2026 | maskur ramadhan ran the live app as an outside operator, not an adopter or a lending institution: Proof Room 12 of 12 receipts matched, then a phone wallet credit check of 1,000 cUSDT on the demo borrower returned Decision #3, Approved, Band C (3), awaiting disbursement and not disbursed, tx `0x416e08121ac30f59005bdc74166bd777d85c80b875c5361076f9e39b01b94c8a`. Evidence: https://maskurramadhan.github.io/sealedbureau-evidence-maskur-ramadhan/ |

## Privacy and cost, measured

A credit check costs about 2.71 million HCU and recorded 845,871 to 879,914 gas on BSC testnet depending on storage state, with approved and declined checks executing the identical FHE operation sequence. The most expensive single operation is scalar `FHE.div` rounding requests down to whole 1,000 cUSDT approval buckets, 715,000 HCU spent deliberately so fine amount variations cannot move a decision. Band boundaries use cross multiplication and need no division.

No event carries a credit amount, a band, or a decision outcome. The bureau defines 19 events; bond and slash amounts are public by design, while credit events carry addresses, timing, and decision ids only. Decryption grants are narrow and per snapshot: the requesting lender decrypts its own approved flag and band snapshot, a rival lender decrypts neither total debt nor another lender exposure, an auditor receives derived band and health handles only, and the cashflow and approved amount handles are granted to no user. What stays public is the shape of activity: relationships, timing, check frequency through the public gate counters, and whether a decision was executed. Full operation counts, the HCU pricing source, the gas record, and the leakage audit are in PRIVACY-EVIDENCE.md.

## Limits, stated plainly

- Amounts are encrypted. Addresses and timing are public. Which lender reported, which borrower was checked, and when each step happened can be observed on chain. This product protects amounts and decisions. It does not provide anonymity.
- Encryption does not verify truth. Fully homomorphic encryption protects a cashflow figure while it is used, but it cannot check whether the figure was true when encrypted. That is why cashflow enters through a signed attestation, and why the attestor is accountable for the figure.
- Reporting now carries economic cost, not trust alone. Attestors and lenders lock slashable bonds, disbursement exposure is recorded from the settlement transfer itself, and proven false attestation or lender under reporting slashes the bond. Fraud judgment in the deployed demo rests with the arbiter of record. A two of three ArbiterCouncil with public evidence criteria, a timelock, and an appeal path is built and tested for the next deployment, see ARBITER.md. A loan settled entirely outside the bureau can be disputed but not prevented by the contract.
- Decryption grants are persistent per handle. A grant cannot be taken back for that handle, so grants are narrow: the borrower gets its own aggregate credit file, each lender gets its own stored exposure plus its own decision and band snapshot, and the auditor gets derived band and health handles only. Cashflow and approved amount handles are granted to no user. No lender gets total debt, limit, remaining limit, cashflow, or a rival exposure.
- Bands can still be probed slowly. The contract now caps checks at three per lender and borrower each hour, spaces them one minute apart, and decides in whole 1,000 cUSDT buckets, so fine amount variations cannot move a decision and a probing run is rejected on chain. A patient lender can still learn coarse headroom over many hours. The gate makes probing slow and attributable, it does not make it impossible.
- The relayer wait is real. Encryption took 24 to 32 seconds in the spike, and decryption is also asynchronous. The interface names the waiting state instead of pretending the check is instant.
- The frontend depends on a Sepolia client for key verification, while the contracts run on BSC testnet, chain 97. If that verification path fails, the frontend cannot complete the encrypted flow even when the contracts are healthy.
- The recorded demo bureau settles in a local mock, ConfidentialUSDT, so its receipts stay stable. Settlement itself is proven in the official Zama ERC-7984 cUSDCMock through a parallel bureau, because the bureau talks to its token through the ERC-7984 confidentialTransferFrom interface only. No real funds move, and no real borrower data is used anywhere in the demo.

## Judging highlights

Each official criterion, and where the product answers it.

| Criterion | Where the product answers it |
| --- | --- |
| Use case | Cross lender double borrowing is a problem that only a shared check can solve, and only an encrypted shared check is acceptable to the lenders who must feed it data. The brief and personas are in HACKATHON.md, the scope in MVP.md. |
| Confidentiality design | Amounts stay ciphertext, lenders receive a decision and band instead of exact borrower figures, grants are narrow because they are persistent, the auditor sees derived handles only, and the public edges, addresses and timing, are named. Measured HCU cost, ACL grants, event leakage, and gas side channels are in PRIVACY-EVIDENCE.md. Full design account in ARCHITECTURE.md. |
| Functionality end to end on BSC testnet | One full product flow ran on chain 97 against the deployed contracts: attest, decrypt limit and band, approved check, disburse, second lender exposure, declined check, anti probing rejection, repayment with decrypted total debt before and after, the same request approved after repayment, auditor derived view. Transaction hashes are in the proof table above and in `deployments.json`. |
| UX for encrypted state | The interface names encrypting, pending, encrypted, and decrypted states, and shows the relayer wait as a wait with a reason. Copy for hero, buttons, empty states, and errors is set in BRAND.md. |
| Mainnet readiness | Named gaps rather than promises: pointing settlement at a production confidential token through the proven ERC-7984 interface, seating three genuinely independent council signers, a lending institution pilot beyond the outside operator test recorded above with a send ready packet in PILOT.md, probing monitoring beyond the on chain gate, removal or replacement of the Sepolia key verification dependency, and an independent security audit beyond the self audit in SECURITY-AUDIT.md before any real funds or real data. |

## Run locally

Contracts:

```bash
npm install
npm test
```

Frontend:

```bash
cd frontend
npm install
npm run dev
```

Contract tests and the frontend run against the local setup described in their own folders. The live demo path targets BSC testnet, chain 97, and the frontend requires a Sepolia client for key verification, as noted in the limits above.

## Folder structure

```text
zama-credit-bureau/
  HACKATHON.md       Contest tracker, criteria, deliverables, phase checklist, brief, personas
  MVP.md             One sentence definition, Must, Should, and Will not scope, critical flow, gates
  BRAND.md           Name check, positioning, tagline, voice, example copy
  ARCHITECTURE.md    Diagram, contract design, limit policy, decryption table, threat model
  PRIVACY-EVIDENCE.md HCU counts, ACL evidence, event leakage audit, gas side channels
  EVOLUTION.md       Winner pattern, strict score estimate, proof room rationale, remaining holes
  README.md          This file: problem, solution, proof, feature status, limits, judging map
  contracts/         SealedBureau, its ERC-7984 settlement interface, and the ConfidentialUSDT mock
  test/              Contract tests
  frontend/          Web app for attesting, reporting, checking, disbursing, and repaying
```

## Demo data

All demo data is synthetic and labelled as synthetic where it appears. Demo borrowers, lenders, attestors, cashflow figures, exposures, and amounts are invented for testnet demonstration. The token is a mock confidential USDT. No real person, real business, real cashflow, or real debt is represented, and no real funds move at any point in the demo.
