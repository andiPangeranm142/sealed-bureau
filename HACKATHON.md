# SealedBureau - Hackathon Tracker

## Contest

- Contest: BNB Chain Privacy Hackathon
- Track: Zama - Confidential Onchain Finance
- Product: SealedBureau
- Tagline: Credit checks without seeing the credit
- Network for the working product: BSC testnet, chain 97
- Submission deadline: 15 January 2027, 23:59 UTC, which is 16 January 2027, 06:59 WIB
- Judging completes: 22 January 2027, 23:59 UTC

## Prize for this track

- Total track prize: 10,000 cUSDT
- Up to five winners, split as follows:
  - 3,500 cUSDT
  - 2,500 cUSDT
  - 2,000 cUSDT
  - 1,000 cUSDT
  - 1,000 cUSDT

This document records the prize structure as published for the track. It makes no claim about placement or outcome.

## Official judging criteria

The product is built and checked against these criteria:

1. Use case. A clear, real problem where confidentiality changes what is possible, not a generic demo with encryption added at the end.
2. Confidentiality design. A sound account of what stays encrypted, what stays public, who can decrypt what, and where the design stops protecting the user.
3. Functionality end to end on BSC testnet. The full flow runs on BSC testnet, chain 97, from encrypted input to a decrypted decision, not only in local tests.
4. UX for encrypted state. The interface makes pending, encrypted, and decrypted states legible, including the wait for relayer encryption and decryption.
5. Mainnet readiness. A credible path from the testnet build to a production deployment, with named gaps rather than hand waving.

## Submission deliverables

- [x] Codebase link: https://github.com/andiPangeranm142/sealed-bureau
- [x] App website link: https://sealed-bureau.pages.dev
- [ ] X post
- [ ] Video pitch, 3 minutes
- [ ] X thread or article

The codebase and app website links above are live and have been checked. The X post, video pitch, and X thread or article are not submitted yet. Each remaining item is added here only after it exists and has been checked live.

## Phase checklist

Status is recorded as it stands. A box is checked only when the phase is actually done.

- [x] Kickoff. Track, rules, prize split, deadline, and judging criteria read and recorded in this file.
- [x] Idea check. The first generic confidential credit idea was dropped after a field check showed that shape was already crowded. The current concept, a cross lender credit bureau with a double borrowing shield, replaced it.
- [x] Market check lite. Prior confidential lending and credit projects were reviewed at a light level to avoid repeating a known shape. This was a lite check, not a full market study.
- [x] MVP. Scope, critical flow, cuts, and gate criteria are written in MVP.md.
- [x] Brand. Name check, positioning, tagline, and voice are written in BRAND.md.
- [x] UI direction. Sealed vault ledger: archive paper, wax seal red, brass, Fraunces display with Inter body, role tabs and ledger forms. Recorded in the frontend styles.
- [x] Build. Contracts deployed on BSC testnet chain 97: SealedBureau `0x63dca947f287075f7c49453d953cfca205600337`, ConfidentialUSDT mock `0x73d818fec545720ffaebfc42327baac4519eb31f`. One full flow proven on testnet: attestation, limit and band decryption, approved check, disbursement, second lender exposure, declined check, anti probing cooldown rejection, repayment with total debt decrypted before and after, the same request approved after repayment, auditor derived view. The earlier deployment record, including its own repayment proof, is kept inside deployments.json. Evidence in `deployments.json`. Frontend built and connected to those addresses.
- [ ] Polish. Not started. Polish begins only after the end to end flow works on BSC testnet.
- [x] README. Proof table filled with deployed addresses, transaction hashes, and test results checked against RPC receipts.
- [ ] Pitch. Not started. No pitch script or deck exists yet.
- [ ] Video. Not started. The 3 minute video pitch is recorded only after the live flow can be shown as it actually runs.
- [ ] Rehearsal. Not started. A timed rehearsal of the judge path, from a fresh visit to a decrypted decision, is still to be done.

### Notes on phases that have not run yet

- UI direction, polish, pitch, video, and rehearsal have not run. Nothing in this tracker should be read as claiming they have.
- Build is partly proven by the spike and partly open. The spike proved the Zama path on chain 97. It did not prove the product contracts, the frontend, or the full four step flow.
- README exists as a draft. Its placeholders are deliberate. Filling them requires a real deploy and real test output, checked after the fact.

## One page product brief

### Problem

A borrower can take loans from several lenders at once. Each lender sees only its own loan, so no single lender can tell whether the borrower is already stretched across the market. That blind spot is where double borrowing and quiet over borrowing grow.

The obvious fix, a shared credit bureau, creates a second problem. If every lender can read a borrower's total debt, income, and exposure at rival lenders, the bureau becomes a surveillance tool and a competitive leak. Lenders will not report into it, and borrowers will not consent to it.

### Solution

SealedBureau is a cross lender credit bureau where the numbers stay encrypted. Lenders report each borrower's exposure as ciphertext. The contract keeps an encrypted aggregate of total debt across all lenders. When a lender asks for a credit check, the contract compares the encrypted total against an encrypted global limit and returns only a decision and a utilization band, which only the requesting lender can decrypt.

The lender learns enough to decide: approved or not, and how full the borrower's limit already is, in a coarse band from 1 to 4. The lender does not learn the borrower's total debt, cashflow, or exposure at any other lender.

### How it works, in brief

1. An attestor signs an attestation over a borrower's encrypted monthly cashflow. The contract derives an encrypted global limit of six times that cashflow.
2. Each lender reports its exposure to the borrower as ciphertext. Reporting again replaces that lender's previous figure, so the aggregate stays current without double counting.
3. A lender requests a credit check for a proposed amount. The contract computes the decision and the utilization band on ciphertext and grants decryption of those two derived handles to the requesting lender only.
4. If approved, disbursement moves mock confidential USDT to the borrower and records the new exposure. Repayment reduces the borrower's encrypted debt.

### Why confidentiality is the product, not a feature

Without encryption, this bureau either leaks commercially sensitive data or does not get adopted. With encryption, lenders can check a shared limit without exposing their books to each other, and borrowers get a fair check without publishing their finances. Remove the encryption and the product stops being acceptable to the people who must feed it data.

### What is proven so far

- A technical spike ran on BSC testnet, chain 97, at contract 0x2e6e6c2ac0c4ca12dcb4d39dcb01be9bd45ac5de.
- Relayer encryption took 24 to 32 seconds in that spike.
- A band computed on ciphertext decrypted to the correct value.
- The official Zama configuration is live on chain 97.
- The frontend must use a Sepolia client for key verification. That dependency is part of the design and is stated plainly in ARCHITECTURE.md.

### What is not proven yet

- The product contracts are not deployed. Their addresses, transaction hashes, and test results are placeholders in README.md until deploy.
- The frontend is being built in parallel and has not yet been checked end to end against the product contracts.
- No real lender, attestor, or borrower uses this yet. All demo data is synthetic and labelled as such.

## Personas

### Judge persona

A technical judge for the Zama track who has seen many confidential finance demos. This judge checks, in order: whether the use case truly needs confidentiality, whether the confidentiality design is honest about its edges, whether the flow really runs end to end on BSC testnet, whether the interface explains encrypted state without hiding the wait, and whether the path to mainnet is credible. This judge distrusts claims without a transaction hash, a decrypted value on screen, or a stated limit. The product answers this judge with a live flow, coarse bands instead of raw numbers, and a written list of what stays public.

### Lender persona

A credit officer at a small onchain lender. She wants one answer before approving a loan: is this borrower already near a safe total limit across the market. She will not share her own exposure figures with rival lenders, and she will not trust a bureau that lets rivals read them. She needs the check to be fast enough to sit inside an approval flow, and she needs the result to be a clear decision, not a raw number she must interpret under pressure.

### Borrower persona

A small business owner who borrows working capital from more than one lender. He accepts a credit check as part of borrowing. He does not accept publishing his cashflow, his total debt, or which lenders he uses. He needs to know what is checked, what the lender sees, and that a band is shared rather than his books.

### Attestor persona

A party trusted to state a borrower's monthly cashflow, for example from bank or payment records held off chain. The attestor signs an attestation over the encrypted cashflow handle. The attestor is accountable for the truth of the figure, because fully homomorphic encryption protects the figure in use but cannot check whether the figure was true when it was encrypted.

### Auditor persona

A reviewer who needs to confirm the bureau behaves as claimed without becoming a new leak. The auditor receives only derived handles, the band and a health signal, never the underlying amounts. The auditor checks that decisions follow the limit policy, not what any borrower owes.
