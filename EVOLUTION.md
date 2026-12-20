# SealedBureau evolution notes

Why this upgrade exists, what pattern it follows, and what it does not claim.

## Winner pattern, read from public sources

Zama Developer Program winners across seasons share a shape that is visible in the official winner posts. Confidential Safe Wallet kept the familiar Safe approval workflow and added confidentiality. Ghostlend made lending positions stop signalling the market. Cifra took invoice factoring, a large workflow that cannot sit on a public ledger, and kept amounts encrypted end to end. Paayee won on consumer simplicity. The bounty winners made the confidential token layer legible in one flow.

The strongest visible rivals in this hackathon gallery point the same way. QuietDesk leads on measured anti leakage proof. Disclosure Gate leads on verifiable compliance evidence and explicit HCU accounting. SealedPay leads on distribution through Telegram and an API. Veil402 leads on an agent payment narrative. Menmo leads on breadth and a mainnet claim, with a plaintext escrow caveat. A fresh field read on 20 December 2026 found stronger settlement patterns: VeilBid and CipherOdds settle in the official Zama ERC-7984 cUSDCMock on chain 97, publish measured HCU, and use KMS public decryption with onchain signature checks for aggregate results. Confidential Creator Payroll adds selective disclosure and batch settlement in the same official token. Payroll and sealed bid shapes are crowded. No cross lender credit bureau duplicate was visible.

The pattern is not a feature list. It is a familiar workflow, a confidentiality boundary a judge can inspect, measured cost, and a distribution path into software people already use.

## What changed in SealedBureau

The app now opens on a Proof tab. With no wallet connected, it reads BNB Chain testnet RPC live and verifies six recorded receipts by status and exact gas: attestation, first approval, rival exposure, double borrowing decline, repayment, and approval after repayment. It also reads both contract code objects and the public decision count. A row passes only when the chain answer matches the deployment record.

The same tab states the decryption boundary as a table, repeats the measured HCU cost and the public edges, gives lenders a copyable viem starter, and names the mainnet readiness gaps without theatre. An adversary view section counts the leakage surface: 18 contract events, zero carrying an amount, band, or verdict, plus the probing cost imposed by the bucket and rate gate. It also carries official settlement receipts: the bureau now talks to its token through the ERC-7984 confidentialTransferFrom interface only, and a parallel bureau at 0x34b527b6070eaf5b2f153e216b0e9188cc2c90da settles in the official Zama cUSDCMock on chain 97, with wrap, a 20,000 disbursement, and a 5,000 repayment proven and decrypted balances matching (official-settlement.json). The recorded demo bureau keeps its local mock so its six receipts stay untouched.

This follows the winner pattern legally. No rival project was copied. The mechanism stays ours: cross lender aggregate debt, attested cashflow, bucketed anti probing checks, and a verdict plus band as the only lender output. What changed is judge path and distribution surface: proof in one click, integration in minutes.

## Strict score estimate

These are builder estimates against the five official criteria, not jury scores. No weights are published.

| Criterion | Before | After | Reason |
| --- | ---: | ---: | --- |
| Use case | 8.0 | 8.0 | Double borrowing needs a shared check that lenders will only feed if figures stay sealed. No duplicate concept was visible in the gallery teardown. |
| Confidentiality design | 7.5 | 8.0 | ACL table, event audit, HCU accounting, and anti probing already existed. The boundary is now inspectable in the app itself. Under reporting remains governance, not proof. |
| Functionality | 8.0 | 8.5 | Full testnet flow was proven. The proof room now re-verifies receipts and contract code live for any visitor. |
| UX | 6.5 | 7.5 | Role panels existed but asked for a wallet first. Judges now land on proof with no wallet, then enter lender, borrower, auditor, or attestor flows. |
| Mainnet readiness | 5.5 | 7.0 | Tests, docs, measured cost, a lender starter, and settlement proven in the official Zama ERC-7984 cUSDCMock through a parallel bureau. A production token, single attestor governance, Sepolia key verification dependency, and no independent audit still cap this score. |

Estimated total moves from 35.5 of 50 to 39.5 of 50 with bonded governance proven. That is a stronger entry, not a promised placement. The field was 23 Zama projects at teardown and can grow until the deadline.

## Remaining holes

- Lender under reporting and attestor truth now carry bonded, slashable cost and settlement bound exposure, proven on chain. Fraud judgment still rests with the arbiter of record, and loans settled entirely outside the bureau can only be disputed, not prevented.
- Addresses, timing, relationships, and check frequency are public.
- A patient lender can probe coarse headroom slowly. The gate makes it slow and attributable.
- No real lender pilot, no production token yet (official testnet token settlement is proven), no independent security review.
- Decryption from a physical phone browser still needs a manual check.
- Final HackQuest submission and reward wallet connection remain separate steps.

Bonded governance is proven on a parallel bureau at 0x68c09f92cc54627ad1209ab54d28035fda292032 (governance-proof.json). Attestors and lenders lock a 0.01 tBNB bond before attestations and credit checks count, unbonded attestations revert, and disbursement exposure is recorded from the official cUSDCMock settlement transfer itself rather than a voluntary lender report. A challenged attestation resolved as fraud proven slashed the attestor bond to zero and deregistered the attestor on chain (tx 0xf2adb6ccd7bda7214a521676e0c7bb41af00ae56015d9f2b09740b7446dc176f). Lender under reporting disputes slash the same way. The arbiter of record resolves disputes in this deployment, so fraud judgment remains a governed decision while the economic cost is enforced by the contract. An auditor can open a challenge from the derived band and health view alone.
