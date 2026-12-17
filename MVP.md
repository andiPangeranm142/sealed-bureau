# SealedBureau - MVP Definition

## One sentence definition

SealedBureau is a cross lender credit bureau on BSC testnet where lenders report borrower exposure as ciphertext, the contract aggregates total debt under encryption, and a requesting lender decrypts only an approval decision and a utilization band, never the borrower's amounts.

## Must have

These items define the MVP. If any one of them is missing, the product does not yet do the job it claims to do.

- Lender, attestor, and borrower registry. Only registered lenders can report exposure and request credit checks. Only a registered attestor can attest cashflow. Only a registered borrower can be checked, disbursed to, and repay.
- Signed cashflow attestation. An attestor signs an attestation over the borrower's encrypted monthly cashflow handle, with a nonce that prevents replay. The contract derives an encrypted global limit of six times the attested monthly cashflow.
- Encrypted exposure reporting. Each lender reports its exposure to a borrower as ciphertext. A later report from the same lender replaces its earlier figure instead of adding to it, so the aggregate reflects current exposure per lender.
- Encrypted cross lender aggregate. The contract maintains total debt across all lenders as ciphertext. No party reads the plaintext total through the product.
- Credit check with a coarse answer. A lender requests a check for a proposed amount. The contract computes an approved flag and a utilization band from 1 to 4 on ciphertext, without dividing ciphertext. Only the requesting lender can decrypt the decision and the band snapshot.
- Disbursement in mock confidential USDT. An approved check can be executed as a disbursement that moves mock confidential USDT to the borrower and records the new exposure in the encrypted aggregate.
- Repayment. A borrower repays, and the encrypted debt falls by the repaid amount. A later check reflects the lower utilization.
- Auditor view limited to derived handles. An auditor can decrypt band and health handles only. The auditor cannot decrypt cashflow, total debt, exposure, or limit amounts.
- Honest encrypted state in the interface. The interface shows when a value is being encrypted, when a transaction is pending, when a result is encrypted and waiting, and when a decrypted decision is available. The relayer wait, measured at 24 to 32 seconds in the spike, is shown as a wait, not hidden behind a spinner with no explanation.
- Synthetic demo data, labelled. Every demo borrower, lender, and amount is synthetic, and the interface and documents say so where the data appears.

## Should have

These items strengthen the MVP but do not define it. They are built only after every Must have item works end to end.

- A remaining limit signal expressed as a band or a coarse range, computed without dividing ciphertext, so a lender can size an offer without seeing the exact headroom.
- A health signal for the auditor that summarises whether decisions are tracking the limit policy over time.
- Clear empty states for a borrower with no attestation, a lender with no reported exposure, and a check requested before any data exists.
- A judge path that runs from a fresh visit to a decrypted decision with seeded synthetic accounts, without manual contract calls.
- Error states that name the failing step, for example a rejected attestation signature, a replayed nonce, or a disbursement that exceeds the mock token balance.

## Will not have

These items are out of scope for this MVP, on purpose.

- Real money. The token is a mock confidential USDT for testnet demonstration. No real funds move.
- Real borrower data. No real cashflow, debt, or identity data is collected, stored, or shown.
- Credit scoring beyond the limit policy. There is no risk model, no interest rate engine, and no default prediction. The decision follows the stated limit and band policy only.
- Liquidation, collateral management, or collections. The MVP checks credit and moves a mock disbursement. It does not manage what happens after a default.
- A public borrower profile or search. There is no way to browse borrowers or look up a person outside a lender initiated check.
- Exact amount disclosure to any lender. No feature reveals total debt, cashflow, or another lender's exposure in plaintext, including to the lender who reported part of it through the bureau.
- Mainnet deployment. The MVP runs on BSC testnet, chain 97. Mainnet readiness is described as a path with named gaps, not shipped as a deployment.

## Critical flow, four steps

The MVP is judged by whether these four steps run in order, on BSC testnet, with real encryption and real decryption.

### Step 1. Attest cashflow and set the limit

An attestor encrypts a borrower's monthly cashflow through the relayer, then signs an attestation over the resulting ciphertext handle with a fresh nonce. The contract verifies the signature and the nonce, stores the encrypted cashflow, and derives the encrypted global limit as six times the monthly cashflow. Nobody reading the chain learns the cashflow or the limit.

### Step 2. Report exposure across lenders

Each lender encrypts its current exposure to the borrower and reports it. The contract replaces that lender's previous exposure figure and recomputes the encrypted total debt across lenders. A second lender reporting does not reveal the first lender's figure, and neither lender can read the aggregate.

### Step 3. Request a credit check and decrypt the decision

A lender encrypts a proposed amount and requests a check. The contract tests, on ciphertext, whether total debt plus the proposed amount stays within the global limit, and computes the utilization band from 1 to 4. The contract grants decryption of the approved flag and the band snapshot to the requesting lender only. The lender decrypts through the relayer and sees a decision and a band, and nothing else about the borrower's finances.

### Step 4. Disburse and repay

If the decision is approved, the lender executes disbursement. Mock confidential USDT moves to the borrower under encrypted balances, and the new exposure enters the aggregate. Later, the borrower repays, the encrypted debt falls, and a fresh check shows a lower band. If the decision is not approved, no disbursement executes, and the interface says why in plain terms without revealing amounts.

## What was cut, and why

- Exact remaining limit in plaintext. Cut because an exact headroom figure, combined with a lender's own known exposure, lets that lender work backwards toward the borrower's total debt and cashflow. A band gives enough to decide without opening that arithmetic. A coarse remaining limit signal remains a Should have, and only in banded form.
- Division based utilization percentage. Cut because the design computes bands with comparisons and multiplication instead of dividing ciphertext. A percentage would also be a finer signal than a lender needs, and finer signals leak more across repeated checks.
- Borrower facing dashboard with full history. Cut for scope. The borrower persona matters for consent and clarity, but the critical flow is lender initiated. A minimal borrower view that shows what is checked and what a lender sees can follow after the four steps work.
- Multiple attestor quorum. Cut for scope. One registered attestor with a signed, nonce protected attestation proves the accountability point. A quorum raises real questions about disagreement and liability that a testnet MVP cannot settle honestly.
- Interest, fees, and repayment schedules. Cut because they do not change the confidentiality question this product exists to answer, and each one adds surface where a demo can look complete while the core check is weak.
- Cross chain deployment. Cut because the track requires the flow on BSC testnet, chain 97, and the proven spike ran there. The Sepolia dependency for key verification is already a named constraint. Adding more chains would dilute the proof.
- Automated underwriting rules beyond the limit. Cut because invented scoring would be decoration. The stated policy, a global limit of six times attested monthly cashflow and bands from 1 to 4, is checkable by a judge and by an auditor.

## Gate criteria

The MVP passes its gate only when all of the following are true, checked against the live testnet flow rather than against intentions.

1. Attestation gate. A signed attestation over an encrypted cashflow handle is accepted once, and the same attestation replayed with the same nonce is rejected.
2. Aggregate gate. Two lenders report exposure for one borrower, one lender reports again with a changed figure, and the resulting band reflects replacement rather than double counting.
3. Decision gate. A check within the global limit decrypts to approved for the requesting lender, and a check that would pass the global limit decrypts to not approved, with the band matching the expected range in both cases.
4. Privacy gate. A non requesting lender cannot decrypt the decision or the band snapshot, and the auditor can decrypt band and health handles while failing to decrypt amount handles.
5. Money movement gate. An approved disbursement moves mock confidential USDT to the borrower and raises utilization on the next check. A repayment lowers utilization on the next check. A disbursement against a not approved decision does not execute.
6. Interface gate. A fresh visitor can follow the four steps in the interface, sees encrypted and pending states named as such, and reaches a decrypted decision without reading contract code.
7. Honesty gate. Every address, transaction hash, and test result shown in README.md and in the interface comes from a checked deploy or a checked run. Placeholders remain placeholders until then, and synthetic data is labelled wherever it appears.

If a gate fails, the MVP is not described as working. The failing gate is named, fixed, and checked again.
