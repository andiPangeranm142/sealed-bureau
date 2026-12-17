# SealedBureau - Architecture

## Overview

SealedBureau runs on BSC testnet, chain 97, using Zama fully homomorphic encryption. Amounts enter the system as ciphertext, are aggregated and compared as ciphertext, and leave the system only as a decision and a utilization band that the requesting lender can decrypt.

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
- Cashflow attestation. An attestor signs an attestation over the borrower's encrypted monthly cashflow handle. The attestation carries a nonce, and the contract rejects a nonce it has already accepted, which blocks replay of an old attestation. The contract stores the encrypted cashflow and derives the encrypted global limit from it.
- Exposure reporting. reportExposure records a lender's current exposure to a borrower as ciphertext. A new report from the same lender replaces that lender's previous figure. The encrypted total debt is maintained as the aggregate across lenders, so replacement keeps the total current without double counting a lender who reports twice.
- Credit check. requestCredit first passes the anti probing gate for that lender and borrower pair, at most three checks each hour and one minute apart, then takes an encrypted proposed amount, rounds it down to a whole 1,000 cUSDT approval bucket, and produces a decision. The decision carries an approved flag as an encrypted boolean, ebool, and a snapshot of the utilization band at check time. The band and the remaining limit are computed with comparisons and multiplication on ciphertext. Ciphertext is not divided anywhere in the policy.
- Disbursement. executeDisbursement acts on an approved decision, moves mock confidential USDT to the borrower, and records the new exposure so later checks see the higher utilization. A decision that is not approved does not disburse.
- Repayment. repay reduces the borrower's encrypted debt. A later check reflects the lower total in its band.
- Auditor access. The auditor receives derived handles only: the band and a health signal. Amount handles, cashflow, total debt, exposure, and limit, are not granted to the auditor.

## Limit policy

- Global limit. The encrypted global limit equals six times the borrower's attested monthly cashflow. In symbols, globalLimit = 6 x attested monthly cashflow. Both sides of that equation stay encrypted.
- Approval rule. A proposed amount is approved when encrypted total debt plus the encrypted proposed amount stays within the encrypted global limit. The comparison runs on ciphertext and yields an encrypted boolean.
- Utilization bands. Utilization is reported as a band from 1 to 4, never as an exact figure:
  - Band 1: total debt is at most one quarter of the global limit.
  - Band 2: total debt is above one quarter and at most one half of the global limit.
  - Band 3: total debt is above one half and at most three quarters of the global limit.
  - Band 4: total debt is above three quarters of the global limit.
- No ciphertext division. Band boundaries are tested by multiplying the encrypted total debt and comparing against multiples of the encrypted limit. For example, band 1 holds when four times total debt is at most the global limit. The same pattern, with the matching multiple, tests each boundary. Remaining limit is handled the same way, as comparisons against the limit, and is surfaced only in coarse form.
- Why bands. A band is enough for a lending decision and coarse enough that repeated checks do not easily reconstruct exact amounts. An exact utilization figure, combined with a lender's own known exposure, would let that lender narrow down the borrower's total debt and cashflow by arithmetic.

## Who can decrypt what

Access control grants are per handle and persistent. The table states the intended grants. A grant, once given for a handle, cannot be taken back for that handle, which is why grants are kept narrow from the start.

| Handle | Borrower | Attestor | Reporting lender | Requesting lender | Other lenders | Auditor | Public |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Attested monthly cashflow | No | No, after submission | No | No | No | No | No |
| Global limit | No | No | No | No | No | No | No |
| One lender's reported exposure | No | No | No, through the bureau | No | No | No | No |
| Total debt aggregate | No | No | No | No | No | No | No |
| Proposed amount in a check | No | No | Not applicable | Yes, own input | No | No | No |
| Approved flag, ebool | No | No | Not applicable | Yes | No | No | No |
| Band snapshot for a check | No | No | Not applicable | Yes | No | Derived band handle only | No |
| Health signal | No | No | No | No | No | Yes | No |
| Mock token balance | Own balance only | No | Own balance only | Own balance only | No | No | No |

Notes on the table:

- A lender knows its own exposure and its own proposed amount from its own records, off chain. The bureau does not hand those figures back as decryptable handles, and it never grants one lender access to another lender's figures.
- The requesting lender decrypts the decision and the band snapshot for its own check. A different lender running its own check gets its own decision and band, computed at that time.
- The auditor's band and health handles are derived values. They confirm behaviour against policy without opening amount handles.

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
- The same point applies to lender reported exposure. The bureau aggregates what lenders report. A lender that under reports its exposure weakens the shared check. Registration, accountability, and audit of behaviour are the mitigations available at this layer, and they are governance controls, not cryptographic ones.

### Access control is persistent

- Decryption grants in this system are persistent for a handle. Granting a party access to a handle cannot later be undone for that handle.
- The design therefore grants narrowly and late. The requesting lender receives the decision and band snapshot for its check, not the aggregate behind them. The auditor receives derived band and health handles only, never amount handles, because an amount grant to an auditor could not be withdrawn.
- Fresh checks produce fresh derived handles, so access is scoped to a decision at a point in time rather than to the borrower's ongoing figures.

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

- ConfidentialUSDT is a mock for testnet demonstration. It proves encrypted balance movement alongside the bureau. It is not a production stablecoin integration, and no real cUSDT or real funds are involved in the MVP.

## Proven ground this architecture stands on

- A technical spike ran on BSC testnet, chain 97, at contract 0x2e6e6c2ac0c4ca12dcb4d39dcb01be9bd45ac5de.
- Relayer encryption in that spike took 24 to 32 seconds, and a band computed on ciphertext decrypted to the correct value.
- The official Zama configuration is live on chain 97.
- The product contracts and frontend are being built in parallel with this document. Their addresses and transaction hashes belong in README.md after deploy, as checked facts, not as predictions written here.
