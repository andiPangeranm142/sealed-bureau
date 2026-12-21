# SealedBureau privacy and cost evidence

Measured cost and measured leakage for the deployed SealedBureau contracts on BSC testnet, chain 97. Every number below comes from one of three sources, named next to the number: the contract source in `contracts/`, the transaction record in `deployments.json`, or the official FHE operator price table shipped inside the `@fhevm/hardhat-plugin` package used by this project (`operatorsPrices`, vendored verbatim from the fhevm repository, which that file names as the source of truth for HCU pricing). Nothing here is estimated from memory.

The gas figures are the `gasUsed` values recorded in `deployments.json`. Every current deployment step, plus both contract deployments, was read back from a BSC testnet RPC endpoint and matched the recorded value and success status. Each figure is tied to its transaction hash so any reader can check it on a block explorer in one click.

## How cost is counted

Zama prices homomorphic work in Homomorphic Complexity Units, HCU. Each FHE operation costs HCU depending on the operation, the encrypted type width, and whether one operand is a plaintext scalar. The prices used here, for the operations this contract actually calls:

| Operation | Type | Scalar operand | HCU |
| --- | --- | --- | --- |
| add | euint64 | no | 162,000 |
| add | euint64 | yes | 133,000 |
| sub | euint64 | no | 162,000 |
| mul | euint64 | yes | 365,000 |
| div | euint64 | yes | 715,000 |
| le | euint64 | no | 149,000 |
| le | euint8 | yes | 58,000 |
| ge | euint64 | no | 152,000 |
| lt | euint64 | no | 146,000 |
| min | euint64 | no | 219,000 |
| min | euint64 | yes | 150,000 |
| and | ebool | no | 25,000 |
| select | euint64 or euint8 | n/a | 55,000 |
| trivial encrypt of a constant | any | n/a | 32 |

Two operations carry no HCU price in the official table and are counted as unpriced, not as zero cost in the real world: `FHE.fromExternal`, which verifies the input proof, and the ACL calls `FHE.allow`, `FHE.allowThis`, and `FHE.allowTransient`, which write access control state and show up in gas instead.

All amounts in SealedBureau are euint64 micro units. The band is euint8 and the decision flag is ebool. No wider encrypted type is used anywhere, which keeps every operation in the cheaper half of the price table. There is no ciphertext to ciphertext multiplication in the contract at all: every `mul` multiplies by a small plaintext constant (2, 4, or 6, or the approval bucket), priced at 365,000 HCU instead of the 596,000 HCU a ciphertext to ciphertext euint64 multiplication would cost.

## FHE operations per function, counted from the source

Counts are for the steady state: borrower registered, cashflow attested, exposure and balance handles already initialized. First touch of a fresh handle adds one trivial encrypt of zero (32 HCU) plus storage writes, noted where it matters. The shared internal routine `_recompute` runs at the end of almost every state changing call, so it is counted once here and referenced by name below.

`_computeBand` (contracts/SealedBureau.sol): three euint64 `le` comparisons (149,000 each), two scalar `mul` by 2 and by 4 (365,000 each), three euint8 `select` (55,000 each), four trivial encrypts of band constants. Total 1,342,128 HCU. Band boundaries are tested by cross multiplication, so no division is needed here. If no cashflow has been attested, a plaintext branch returns band 4 immediately; that branch reveals only that no attestation exists, which the public `CashflowAttested` event already shows.

`_recompute`: scalar `mul` by 6 for the global limit (365,000), scalar `min` against the amount cap (150,000), one `_computeBand` (1,342,128), `lt` for remaining limit (146,000), `sub` (162,000), `select` (55,000), `le` for health (149,000). Total 2,369,128 HCU. This is the price of keeping limit, band, remaining limit, and health fresh after every change, and it dominates most calls below.

| Function | FHE operations beyond `_recompute` | Total HCU | Recorded gasUsed |
| --- | --- | --- | --- |
| `registerBorrower` | three trivial encrypts; `_recompute` with the no cashflow band shortcut | about 1,027,000 | 705,901 |
| `submitCashflowAttestation` | `fromExternal` (unpriced), scalar `min` cap (150,000) | 2,519,128 | 914,390 |
| `requestCredit` | `fromExternal` (unpriced), scalar `div` by the approval bucket (715,000), scalar `mul` back up (365,000), `le` against remaining limit (149,000), euint8 `le` band at most 3 (58,000), ebool `and` (25,000), `select` approved amount (55,000), one `_computeBand` (1,342,128); no `_recompute` | 2,709,128 | 879,914 approved, 862,814 declined, 845,871 approved after repayment |
| `reportExposure` | `fromExternal` (unpriced), scalar `min` (150,000), `ge` (152,000), `sub` (162,000), `select` (55,000), `lt` (146,000), `sub` (162,000), `select` (55,000), `add` (162,000), `ge` (152,000), `sub` (162,000), `select` (55,000) | 3,782,128 | 1,260,640 |
| `executeDisbursement` | token transfer: `min` against balance (219,000), `sub` (162,000), `add` (162,000); bureau: two `add` for exposure and total debt (162,000 each) | 3,236,128 | 1,258,139 |
| `repay` | `fromExternal` (unpriced), scalar `min` (150,000), token transfer (543,000 as above), `min` against exposure (219,000), `sub` (162,000), `ge` (152,000), `sub` (162,000), `select` (55,000), `add` repaid total (162,000) | 3,974,128 | 1,412,724 |
| `reportRepayment` | `fromExternal` (unpriced), scalar `min` (150,000), `min` against exposure (219,000), `sub` (162,000), `ge` (152,000), `sub` (162,000), `select` (55,000), `add` repaid total (162,000); no token transfer | 3,431,128 | not exercised on testnet; proven in mock tests |
| `refreshAuditorView`, per auditor | one `_computeBand` (1,342,128), `le` health (149,000) | 1,491,128 | 443,564 for one auditor |
| `grantAuditor` | none | 0 | 93,014 |
| token `faucet` | scalar `add` (133,000) | 133,000 | 260,475 |
| `registerLender`, `registerAttestor`, token `setOperator` | none | 0 | 45,431, 45,454, 46,613 |

Gas figures are from `deployments.json`, current deployment, bureau `0x63dca947f287075f7c49453d953cfca205600337`, token `0x73d818fec545720ffaebfc42327baac4519eb31f`. Deploy gas was 4,705,355 for the bureau and 1,668,349 for the token.

Three cost facts worth stating plainly:

1. The single most expensive operation in the contract is the scalar `div` that rounds a credit request down to a whole 1,000 cUSDT approval bucket: 715,000 HCU, about a quarter of the whole `requestCredit` call. It buys the anti probing granularity, so it is a deliberate purchase, not an accident. Any future cost work should start there.
2. `_recompute` at about 2.37 million HCU runs on every attestation, exposure report, disbursement, and repayment. It is the cost of an always fresh band, remaining limit, and health signal. The alternative, computing derived values only when asked, would move that cost to read paths and leave stale handles between calls.
3. HCU and gas do not move in lockstep. `refreshAuditorView` spends 1.49 million HCU for 443,564 gas, while `reportExposure` spends 3.78 million HCU for 1,260,640 gas. HCU prices the off chain homomorphic work; gas prices the on chain symbolic execution, ACL writes, and storage. Both numbers are reported here because a reader who sees only one of them gets half the cost picture.

## Who can see what, derived from the ACL grants in the source

Decryption rights come only from `FHE.allow` calls. The table below is read off those calls in `contracts/SealedBureau.sol` and `contracts/ConfidentialUSDT.sol`, and the negative cells are exercised in `test/SealedBureau.ts`: a rival lender failing to decrypt total debt and a rival exposure, an auditor failing to decrypt total debt, and a stranger failing to decrypt an auditor band are all asserted tests, not just intentions.

| Value | Borrower | Requesting lender | Rival lender | Auditor | Public observer |
| --- | --- | --- | --- | --- | --- |
| Attested monthly cashflow | no | no | no | no | no |
| Global limit | yes, own | no | no | no | no |
| Total debt across lenders | yes, own | no | no | no | no |
| Remaining limit | yes, own | no | no | no | no |
| Band and health | yes, own | band snapshot of own check only | no | derived band and health handles only | no |
| One lender exposure | no | yes, own exposure only | no | no | no |
| Approved flag of a check | no | yes, own decision only | no | no | no |
| Approved amount handle | no | no | no | no | no |
| Repaid total | yes, own | no | no | no | no |
| Mock token balance | yes, own | yes, own | own only | no | no |

Notes that keep the table honest:

- The cashflow handle is allowed to the contract itself and to nobody else. Even the borrower and the attestor cannot decrypt it back through the bureau. The borrower does see the derived global limit, which is six times cashflow, so the borrower can of course divide by six; that is the borrower's own figure and no leak to anyone else.
- The approved amount handle is allowed to the contract and, transiently during disbursement, to the token contract. The requesting lender never receives a grant on it. The lender knows what it asked for from its own records, and learns the approved flag and band, but the contract never hands back a decryptable amount.
- Grants are per handle and persistent. A fresh check, a fresh recompute, and a fresh auditor refresh each produce fresh handles, so a grant covers a snapshot at a point in time, not the borrower's ongoing figures. A grant already given cannot be withdrawn for that handle.
- The borrower seeing its own total debt, limit, and remaining limit is deliberate: it is the borrower's own credit file. What the borrower cannot see is the split: no per lender exposure handle is ever granted to the borrower, so the borrower cannot read off which lender reported what through the bureau.

## Events and public state: the leakage audit

Every event in both contracts was checked field by field. SealedBureau defines 19 events: the 11 registry, attestation, exposure, decision, repayment, and auditor events, plus `BondStaked`, `BondWithdrawn`, `AttestationRecorded`, `AttestationChallenged`, `AttestationChallengeResolved`, `LenderReportDisputed`, `LenderDisputeResolved`, and `SettlementExposureRecorded`. No event carries a credit amount, a band, a decision outcome, or a ciphertext handle. Bond and slash amounts are plaintext by design, because the economic penalty must be publicly auditable. ConfidentialUSDT emits `FaucetClaimed` (address only), `ConfidentialTransfer` (from and to addresses only), and `OperatorSet` (holder, operator, and a plaintext expiry timestamp). No transfer amount appears in any log.

What a public observer can still learn, stated without softening:

- Relationships and timing. Which lender reported exposure for which borrower, who asked for a credit check about whom, when a disbursement or repayment happened, and in what order. Amounts and outcomes stay sealed; the shape of the activity does not. This product protects amounts and decisions, not anonymity.
- Decision metadata. `getDecision` returns the lender, the borrower, and whether the decision was executed, in plaintext, to anyone who asks. The approved flag, approved amount, and band snapshot come back as handles that only the requesting lender can decrypt. An observer who watches a `CreditRequested` event followed by a `DisbursementExecuted` event for the same decision id can infer the check was very likely approved, because lenders do not normally disburse declined decisions. The contract itself would also execute a declined decision, transferring an encrypted zero and emitting the same event, so the inference is behavioural, not cryptographic, but it is real and it is not hidden.
- Check gate counters. `getCheckGate` is public by design: checks in window, window start, last check time, total checks, and next allowed time for any lender and borrower pair. This makes probing attributable. It also tells an observer exactly how often each lender checks each borrower.
- Registry and roles. `isLender`, `isAttestor`, `isBorrower`, and `isAuditor` are public. Attestation issue time and nonce travel in plaintext calldata, and the signature identifies the attestor.
- Handle values. The public getters return ciphertext handles to anyone. A handle does not reveal its plaintext without an ACL grant, but handle changes are visible, so an observer can tell that a value changed and when.
- Mock token faucet. `faucet` takes a plaintext amount in calldata and `totalMinted` is public, so faucet claims reveal their size. This is a testnet mock with no real funds; a production token integration must not inherit a plaintext faucet. Operator expiry timestamps are likewise plaintext.

## Gas and timing side channels, from the recorded transactions

The operation sequence inside every function is fixed by the source: branches on encrypted values are `select` calls, never plaintext `if` statements, so an approved check and a declined check execute the same FHE operations in the same order. The recorded gas bears that out, with one wrinkle worth reporting exactly as observed.

Approved check: 879,914 gas. Declined check: 862,814 gas. Difference 17,100 gas, about 1.9 percent. The same comparison in the earlier deployment recorded in `deployments.json` shows 822,046 approved against 804,970 declined, a difference of 17,076 gas. A near identical gap in two deployments points at a systematic storage effect rather than the decision bit: in both flows the approved check was the first decision ever pushed to the decisions array, where writing the array length from zero costs more than writing it from a nonzero value, while the declined check was the second. The third recorded check, approved after repayment at 845,871 gas, is the cheapest of the three despite being approved, which fits the storage explanation and contradicts a decision bit explanation. This is a reasoned reading of three data points per deployment, not a proof; a controlled experiment alternating approved and declined checks at the same array position would settle it, and that experiment has not been run.

Two smaller plaintext branches exist and are named here rather than discovered later. First touch of an exposure or balance handle initializes it to an encrypted zero, so a first report for a lender and borrower pair costs slightly more than a later one; the `ExposureReported` event already makes first reports public. The no cashflow band shortcut described earlier is the same kind of branch, and the attestation event already makes that state public. Neither branch reveals an amount.

Relayer latency is a timing fact, not a leak: encryption took 24 to 32 seconds in the recorded spike, and decryption is asynchronous. The interface names the waiting state instead of pretending the check is instant.

## Limits that remain, unchanged

- A patient lender can still probe coarse headroom over many hours. The gate allows three checks per lender and borrower each hour, spaced one minute apart, decided in whole 1,000 cUSDT buckets. That makes probing slow and attributable; it does not make it impossible.
- False attestation and lender under reporting carry slashable bond cost, and disbursement exposure is recorded from the settlement transfer itself, proven in governance-proof.json. Encryption still does not prove a figure was true when reported, fraud judgment rests with the arbiter of record, and loans settled entirely outside the bureau can be disputed but not prevented.
- Addresses, timing, relationships, check frequency, and decision execution are public, as detailed above.
- The token is a testnet mock. No real funds and no real borrower data are involved anywhere in the demo.

