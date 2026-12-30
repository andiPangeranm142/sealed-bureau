# Arbiter council

Fraud judgment no longer has to rest with one owner key. `ArbiterCouncil.sol` is the dispute path for the next deployment:

- Three council signers, two votes decide. One signer can never slash, clear, or redirect a bond.
- Bonds are escrowed in the council contract. The bureau operator holds no key over them.
- A verdict enters a public timelock before execution. Production parameter: at least 48 hours, set in the constructor.
- During the timelock the challenged party may appeal once with new evidence, anchored by hash. Execution then needs two signers to reaffirm, and a fresh timelock runs.
- Evidence criteria, stated publicly: a case is upheld only when the evidence shows a signed attestation or settlement record that contradicts the reported figure, or a second bureau record for the same loan. Evidence stays off chain, its hash is anchored on chain so the record cannot change after the fact.
- Fraud proven slashes the challenged bond half to the challenger and half to the borrower and returns the challenger bond. A cleared case returns the challenged bond and pays the challenger bond to the challenged party.

## Proof status, stated plainly

- Four Hardhat tests pass (`test/ArbiterCouncil.ts`): one vote cannot decide, two votes queue the verdict, execution reverts inside the timelock, slash pays exactly after the timelock, appeal pauses execution until two reaffirmations and a fresh timelock, cleared verdict returns both bonds, non signers and double votes revert.
- A council instance was deployed on BSC testnet during the proof run, but the full on chain dispute flow is not yet proven there: the throwaway proof wallet ran out of tBNB mid run and the official faucet gates claims behind a mainnet balance check. `scripts/prove-arbiter-council.mjs` runs the whole flow end to end once the proof wallet is refilled. Until that run lands, the mechanism is proven locally, not on testnet.
- The deployed demo and governance bureaus still resolve disputes through the arbiter of record. The council replaces that path in the next deployment, it does not rewrite history.
- Production seats must be three genuinely separate people, for example a lender association representative, an independent auditor, and a borrower advocate, none of them the bureau operator. Code removes the single key. It cannot manufacture independent people.
