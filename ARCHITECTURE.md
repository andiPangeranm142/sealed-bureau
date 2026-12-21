# SealedBureau - Architecture

## Overview

SealedBureau runs on BSC testnet, chain 97, using Zama fully homomorphic encryption. Amounts enter the system as ciphertext and are aggregated and compared as ciphertext. A requesting lender can decrypt only its own decision and band snapshot. The borrower can decrypt its own credit file: global limit, remaining limit, total debt, repaid total, band, and health. Measured cost and leakage evidence is in PRIVACY-EVIDENCE.md.

Two contracts carry the design:

- ConfidentialUSDT, a mock token in the style of ERC-7984, with encrypted balances held as euint64 values, operator approval for delegated transfers, and transfers limited by the encrypted balance.
- SealedBureau, the bureau itself: a registry of lenders, attestors, and borrowers, signed cashflow attestation, encrypted exposure reporting, an encrypted cross lender aggregate, credit checks that produce a decision and a band, disbursement and repayment against the mock token, and an auditor view limited to derived handles.

The frontend encrypts inputs and decrypts permitted results through the Zama relayer. Key verification in the frontend requires a Sepolia client. That dependency is described in the limits section below, not hidden.

## Diagram

```mermaid
flowchart TD
    subgraph Actors
        AT[Attestor]
        L1[Lender A]
        L2[Lender B]
        BO[Borrower]
        AU[Auditor]
    end

    subgraph Frontend
        FE[Web app]
        RC[Relayer client<br/>encrypt and decrypt]
        SK[Sepolia client<br/>key verification]
    end

    subgraph BSCTestnet[BSC testnet, chain 97]
        SB[SealedBureau contract<br/>registry, attestation,<br/>aggregate, decision, band]
        CT[ConfidentialUSDT mock<br/>encrypted euint64 balances,<br/>operator approval]
        ZC[Zama configuration<br/>live on chain 97]
    end

    AT -->|signs attestation over<br/>encrypted cashflow handle| FE
    L1 -->|reports encrypted exposure<br/>requests credit check| FE
    L2 -->|reports encrypted exposure| FE
    BO -->|repays| FE
    FE --> RC
    FE --> SK
    RC -->|ciphertext inputs<br/>decryption of permitted handles| SB
    SB -->|disbursement and repayment<br/>under encrypted balances| CT
    SB -.->|uses| ZC
    SB -->|decision and band snapshot<br/>decryptable by requesting lender only| L1
    SB -->|band and health handles only| AU
```

## Contract design

### ConfidentialUSDT

- Mock token in the style of ERC-7984. It exists so disbursement and repayment move value under the same confidentiality rules as the bureau, on testnet, with no real funds.
- Balances are encrypted euint64 values. A balance is a ciphertext handle, not a readable number.
- Operator approval lets a holder authorise another account, such as the bureau contract during disbursement, to move funds on the holder's behalf within the approval.
- Transfers are limited by the encrypted balance. A transfer that exceeds the balance does not move more than the balance allows, and the check itself happens without revealing the balance.

### SealedBureau

- Registry. Lenders, attestors, and borrowers are registered before they can act. Reporting, attesting, and checking are restricted to the registered role for each action.
- Cashflow attestation. An attestor signs an attestation over the borrower's encrypted monthly cashflow handle. The attestation carries a nonce, and the contract rejects a nonce it has already accepted, which blocks replay of an old attestation. The contract caps the encrypted cashflow, stores it with a grant to the contract only, and derives the encrypted global limit from it. Neither borrower nor attestor receives a grant on the cashflow handle itself.
- Exposure reporting. reportExposure records a lender's current exposure to a borrower as ciphertext. A new report from the same lender replaces that lender's previous figure. The encrypted total debt is maintained as the aggregate across lenders, so replacement keeps the total current without double counting a lender who reports twice. The reporting lender can decrypt its own stored exposure handle. No other lender, the borrower, and no auditor receives that grant.
- Credit check. requestCredit first passes the anti probing gate for that lender and borrower pair, at most three checks each hour and one minute apart, then takes an encrypted proposed amount and rounds it down to a whole 1,000 cUSDT approval bucket. That rounding is the one division in the contract: scalar `FHE.div` by the plaintext bucket constant, followed by scalar multiplication back up. Approval requires both the bucketed amount to fit the encrypted remaining limit and the current band to be at most 3. The decision carries an approved flag as an encrypted boolean, ebool, an approved amount handle granted to no user, and a snapshot of the utilization band at check time. The requesting lender can decrypt the approved flag and band snapshot only.
- Disbursement. executeDisbursement can be called once by the decision lender. For an approved decision it moves mock confidential USDT to the borrower, capped by the lender token balance inside the token, and records the actual transferred amount as new exposure and total debt. For a declined decision the approved amount is an encrypted zero, so execution transfers zero, still marks the decision executed, and still emits the same event.
- Repayment. repay moves mock confidential USDT from borrower to lender and reduces that lender exposure and total debt by the amount actually transferred, bounded by the recorded exposure. reportRepayment covers repayment settled outside a bureau disbursement. The borrower can decrypt its repaid total.
- Auditor access. The auditor receives derived handles only: the band and a health signal. Amount handles, cashflow, total debt, exposure, and limit, are not granted to the auditor.

## Limit policy

- Global limit. The encrypted global limit is six times the borrower's attested monthly cashflow, with the cashflow capped before multiplication and the product capped at the contract maximum amount. Both sides stay encrypted. The borrower can decrypt its own global limit, so the borrower can infer its own attested cashflow by dividing by six. No lender or auditor receives the limit handle.
- Approval rule. A proposed amount is first rounded down to a whole 1,000 cUSDT bucket. It is approved only when that bucketed amount fits the encrypted remaining limit and the current utilization band is at most 3. The comparisons run on ciphertext and yield an encrypted boolean.
- Utilization bands. Utilization is reported as a band from 1 to 4, never as an exact figure:
  - Band 1: total debt is at most one quarter of the global limit.
  - Band 2: total debt is above one quarter and at most one half of the global limit.
  - Band 3: total debt is above one half and at most three quarters of the global limit.
  - Band 4: total debt is above three quarters of the global limit.
- Band boundaries without division. Band boundaries are tested by cross multiplication: multiplying the encrypted total debt and comparing against the encrypted limit. For example, band 1 holds when four times total debt is at most the global limit. Division appears elsewhere in the contract only as scalar `FHE.div` by the plaintext approval bucket in requestCredit. Remaining limit is computed as limit minus total debt when debt is below the limit, otherwise encrypted zero, and the borrower can decrypt its own exact remaining limit. Lenders and auditors receive no remaining limit grant.
- Why bands. A band is enough for a lending decision and coarse enough that repeated checks do not easily reconstruct exact amounts. An exact utilization figure, combined with a lender's own known exposure, would let that lender narrow down the borrower's total debt and cashflow by arithmetic.

## Who can decrypt what

Access control grants are per handle and persistent. The table states the grants implemented in the contracts. A grant, once given for a handle, cannot be taken back for that handle, which is why grants are kept narrow from the start.

| Handle | Borrower | Attestor | Reporting lender | Requesting lender | Other lenders | Auditor | Public |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Attested monthly cashflow | No | No | No | No | No | No | No |
| Global limit | Yes, own | No | No | No | No | No | No |
| Remaining limit | Yes, own | No | No | No | No | No | No |
| Total debt aggregate | Yes, own | No | No | No | No | No | No |
| Repaid total | Yes, own | No | No | No | No | No | No |
| Current band and health | Yes, own | No | No | No | No | No, derived handles only | No |
| One lender's reported exposure | No | No | Yes, own exposure only | Yes, if it is that lender | No | No | No |
| Proposed amount in a check | No | No | Not applicable | No grant on the stored handle | No | No | No |
| Approved amount | No | No | Not applicable | No | No | No | No |
| Approved flag, ebool | No | No | Not applicable | Yes, own decision only | No | No | No |
| Band snapshot for a check | No | No | Not applicable | Yes, own check only | No | No | No |
| Auditor band and health handles | No | No | No | No | No | Yes, derived handles only | No |
| Mock token balance | Own balance only | Own balance only | Own balance only | Own balance only | Own balance only | Own balance only | No |

Notes on the table:

- This table is read from the `FHE.allow` calls in contracts/SealedBureau.sol and contracts/ConfidentialUSDT.sol. Contract-only grants and transient grants to the token during disbursement or repayment are not user decryption rights.
- The borrower sees its own aggregate credit file, but not the split. No per lender exposure handle is granted to the borrower.
- A lender knows its own exposure and proposed amount from its own records, off chain. The bureau also grants that lender decryption of its own stored exposure handle. It never grants one lender access to another lender's exposure, the total debt, the limit, or the cashflow.
- The requesting lender decrypts the approved flag and band snapshot for its own check. It receives no grant on the proposed amount handle or approved amount handle. A different lender running its own check gets its own decision and band, computed at that time.
- The auditor's band and health handles are fresh derived values. They confirm behaviour against policy without opening amount handles.

## Threat model and honest privacy limits

### What stays encrypted

- Monthly cashflow, global limit, each lender's exposure, total debt aggregate, proposed amounts, and mock token balances are ciphertext on chain.
- Comparisons, aggregation, band computation, and the approval test run on ciphertext. Plaintext amounts are not needed by the contract and are not stored by it.

### What stays public

- Addresses are public. Which lender reported, which borrower was checked, which attestor signed, and which accounts hold mock tokens can be observed on chain.
- Timing is public. When a report, check, disbursement, or repayment happened, and in what order, can be observed. Patterns across timing and addresses can support guesses about activity, even though amounts stay sealed.
- The existence of a relationship is therefore not hidden. SealedBureau protects amounts and decisions. It does not provide anonymity, and the copy must never claim it does.

### Encryption does not verify truth

- Fully homomorphic encryption protects a value while it is used. It does not check whether the value was true when it was encrypted.
- A borrower could encrypt a cashflow figure that does not match reality, and the arithmetic would still run correctly on the false figure.
- That is why cashflow enters through a signed attestation. A registered attestor signs over the encrypted cashflow handle and is accountable for the figure. The signature binds the attestor to that handle, and the nonce blocks replay, but the truth of the underlying cashflow rests on the attestor, not on the cryptography.
- The same point applies to lender reported exposure, so reporting carries slashable economic cost. Attestors and lenders lock a 0.01 tBNB bond before attestations and credit checks count, disbursement exposure is recorded from the official cUSDCMock settlement transfer itself, and proven false attestation or lender under reporting slashes the bond and can deregister the attestor. This is proven on the parallel governance bureau 0x68c09f92cc54627ad1209ab54d28035fda292032 in governance-proof.json. Fraud judgment still rests with the arbiter of record, and loans settled entirely outside the bureau can be disputed but not prevented.

### Access control is persistent

- Decryption grants in this system are persistent for a handle. Granting a party access to a handle cannot later be undone for that handle.
- The design therefore grants narrowly. The borrower receives its own aggregate credit file. Each lender receives its own stored exposure plus the decision and band snapshot for its own checks, not the aggregate behind them. The auditor receives derived band and health handles only, never amount handles, because an amount grant to an auditor could not be withdrawn. Cashflow and approved amount handles are granted to no user.
- Fresh recomputes, checks, and auditor refreshes produce fresh handles, so each grant covers a snapshot at a point in time. Older granted snapshots remain decryptable by their recipients.

### Inference across repeated checks

- Bands are coarse, but they are not free of information. A lender that runs many checks with varied proposed amounts could probe where the approval boundary sits and narrow down the borrower's headroom.
- Mitigations in the contract: coarse bands instead of exact figures, decisions tied to a proposed amount rather than an open ended readout, registered lender identity, a per lender and borrower gate of at most three checks each hour spaced one minute apart, and approval buckets of 1,000 cUSDT so varying an amount inside one bucket cannot move the decision. Gate counters are public, which makes probing attributable. A patient lender can still learn coarse headroom over many hours, so the gate is a cost and attribution control, not a proof that probing is impossible.

### Relayer latency and asynchronous flow

- Encryption and decryption go through the relayer and are asynchronous. In the proven spike on BSC testnet, relayer encryption took 24 to 32 seconds.
- The interface must treat that wait as a first class state. A check is not instant, a decryption is not instant, and the user is told which step is waiting and why.
- Any design that assumes synchronous plaintext answers would misrepresent this system. The four step flow in MVP.md is written around the wait.

### Sepolia key verification dependency

- The frontend must use a Sepolia client for key verification, even though the contracts run on BSC testnet, chain 97, where the official Zama configuration is live.
- This is a real dependency, not a detail. If Sepolia access or the key verification path fails, the frontend cannot complete the encrypted flow, even while the BSC testnet contracts are healthy.
- The dependency is stated in the interface documentation and in README.md, and removing or replacing it is a named item on the mainnet readiness path.

### Mock token limits

- ConfidentialUSDT is a mock for testnet demonstration. It proves encrypted balance movement alongside the bureau. It is not a production stablecoin integration, and no real cUSDT or real funds are involved in the MVP. Settlement and bonded governance are separately proven against the official Zama ERC-7984 cUSDCMock through parallel bureaus.

## Proven ground this architecture stands on

- A technical spike ran on BSC testnet, chain 97, at contract 0x2e6e6c2ac0c4ca12dcb4d39dcb01be9bd45ac5de.
- Relayer encryption in that spike took 24 to 32 seconds, and a band computed on ciphertext decrypted to the correct value.
- The official Zama configuration is live on chain 97.
- The deployed bureau is 0x63dca947f287075f7c49453d953cfca205600337 and the deployed mock token is 0x73d818fec545720ffaebfc42327baac4519eb31f. Transaction hashes, decrypted proof values, and recorded gas are in deployments.json. HCU counts, ACL evidence, event leakage, and gas side channel analysis are in PRIVACY-EVIDENCE.md.
