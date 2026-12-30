# Security audit, self performed

Date: 31 December 2026. Scope: `contracts/SealedBureau.sol`, `contracts/ConfidentialUSDT.sol`, `contracts/ArbiterCouncil.sol`, and the frontend in `frontend/src`.

This is a self audit by the builder. It is not a third party audit and must not be cited as one. An independent audit remains a named mainnet gap.

## Findings fixed in source

1. Excess challenge bond was locked forever. `challengeAttestation` and `disputeLenderReport` accepted any amount at or above `CHALLENGE_BOND` but only ever paid out `CHALLENGE_BOND`, so the excess stayed in the contract with no withdrawal path. Both now refund the excess to the challenger in the same call.
2. Malleable attestation signatures were accepted. `_recoverSigner` now rejects `s` values in the upper half order, the standard low s rule.
3. An auditor grant could never be revoked, and the borrower refresh loop refreshed every auditor ever granted, so the list only grew. `revokeAuditor` now exists and the refresh loop skips revoked auditors. Handles already shared stay decryptable, which FHE ACL cannot undo, and the code says so.

These fixes are in source for the next deployment. The deployed proof contracts are unchanged, so every recorded receipt still matches the code that produced it. The contract still defines 19 events.

## Findings accepted and documented, not fixed

- A lender can report its own exposure up or down arbitrarily through `reportExposure`. That is the reporting surface by design; settlement bound exposure removes it for disbursements, and under reporting settled outside the bureau is disputable and slashable, not preventable.
- A payout receiver that rejects native token can block dispute resolution, because `_pay` reverts the whole resolution. Bonds stay locked rather than being redirected, which fails safe but can stall a case. The council escrow has the same property.
- Decisions have no expiry. An approved decision can be disbursed later against a changed borrower state; the disbursement itself still moves total debt and exposure by the transferred amount, so accounting stays consistent.
- Auditor refresh by the borrower is linear in granted auditors. Revocation keeps the active set small, and an auditor can refresh only its own view.
- Public metadata remains public: addresses, timing, relationships, check frequency, bond and slash amounts. Amounts, bands, and verdicts never appear in events.
- Patient probing can still reveal coarse headroom over hours. The gate caps checks at 3 per lender borrower pair per hour with 1 minute spacing and whole 1,000 cUSDT buckets, so probing is slow, coarse, and attributable.

## Frontend

- No `dangerouslySetInnerHTML`, no `eval`, no private keys or secrets in source. Local storage holds only the PWA install hint dismissal flag.
- COOP same origin and COEP require corp are set by the Pages worker on every response, with Referrer Policy, nosniff, and a restrictive Permissions Policy. FHE runtime isolation depends on these headers.
- Known dependency: the frontend uses a Sepolia client for relayer key verification while contracts run on BSC testnet chain 97. If that path fails, encrypted flows stop even when contracts are healthy.
- Wallet decryption from a physical phone browser remains untested by the builder.

## Method

Manual line review of every external function, ACL grant table cross check against ARCHITECTURE.md, event leakage check, bond accounting trace through stake, challenge, resolve, and withdraw, signature recovery review, and the full Hardhat suite after fixes.
