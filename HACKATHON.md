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
- [x] X post: https://x.com/aeronnnnnnn_/status/2136391616428679374
- [x] Video pitch, 2 minutes 22 seconds: https://www.youtube.com/watch?v=jPq87B_kjRE
- [x] X thread, starting at the X post above

All five links above are live and have been checked. The app runs on its own domain outside GitHub. GitHub holds the codebase only, as the submission form requires a repository link. The app is an installable PWA on iPhone and Android home screens. Only the shell and static assets are cached. Credit checks and proof reads always go to the live chain.

## Submission status

- The project was rebuilt on a fresh HackQuest account after the first account could not bind a reward wallet. The project page is https://www.hackquest.io/projects/SealedBureau-qJPCSy
- Completeness score on the new account: 100, Info Complete, with every Submit Readiness item checked, including Wallet.
- The reward wallet is connected through OKX and shows as 0xc31D...96F5. The address stayed in place after a page reload.
- The submission form is filled for the Zama track only, with the codebase, app website, X post, and video pitch links above.
- Final submission was sent on 25 December 2026 for the Zama track only. The project page shows Submitted to BNB Privacy Hackathon with 100 Info Complete. The demo and pitch video links were updated to the current public video on 31 December 2026 through Edit Submission, with every other field read back unchanged.

## Phase checklist

Status is recorded as it stands. A box is checked only when the phase is actually done.

- [x] Kickoff. Track, rules, prize split, deadline, and judging criteria read and recorded in this file.
- [x] Idea check. The first generic confidential credit idea was dropped after a field check showed that shape was already crowded. The current concept, a cross lender credit bureau with a double borrowing shield, replaced it.
- [x] Market check lite. Prior confidential lending and credit projects were reviewed at a light level to avoid repeating a known shape. This was a lite check, not a full market study.
- [x] MVP. Scope, critical flow, cuts, and gate criteria are written in MVP.md.
- [x] Brand. Name check, positioning, tagline, and voice are written in BRAND.md.
- [x] UI direction. Sealed vault ledger: archive paper, wax seal red, brass, Fraunces display with Inter body, role tabs and ledger forms. Recorded in the frontend styles.
- [x] Build. Contracts deployed on BSC testnet chain 97: SealedBureau `0x63dca947f287075f7c49453d953cfca205600337`, ConfidentialUSDT mock `0x73d818fec545720ffaebfc42327baac4519eb31f`. One full flow proven on testnet: attestation, limit and band decryption, approved check, disbursement, second lender exposure, declined check, anti probing cooldown rejection, repayment with total debt decrypted before and after, the same request approved after repayment, auditor derived view. The earlier deployment record, including its own repayment proof, is kept inside deployments.json. Evidence in `deployments.json`. Frontend built and connected to those addresses.
- [x] Polish. Judge Proof Room is the first tab of the live app. Without a wallet it reads the BSC testnet RPC live and checks twelve receipts: attestation, first approval, rival lender exposure, the declined double borrowing check, repayment, the approval after repayment, official token wrap, disbursement, and repayment, then attestor bond, settlement bound exposure, and false attestation slashing. A row passes only when the receipt status and gas match the deployment record exactly. The same tab carries the who can decrypt what table, the measured cost of one credit check, an adversary view counting 19 bureau events, none carrying a credit amount, band, or verdict, with bond and slash amounts public by design and the probing cost, official settlement receipts in the Zama ERC-7984 cUSDCMock (wrap, disbursement, repayment through a parallel bureau at 0x34b527b6070eaf5b2f153e216b0e9188cc2c90da, evidence in official-settlement.json), and a copyable lender starter for backend integration.
- [x] README. Proof table filled with deployed addresses, transaction hashes, and test results checked against RPC receipts.
- [x] Pitch. The X thread and the video pitch carry the pitch: credit checks without seeing the credit, proven on chain.
- [x] Video. A 2 minute 22 second pitch video is public at https://www.youtube.com/watch?v=jPq87B_kjRE and shows the double borrowing shield, the live app with its switching views and sealed archive, the Judge Proof Room with twelve receipts, settlement in the official cUSDCMock, bonded governance with slashing, the outside operator credit check, honest limits, and where to try it live.
- [ ] Rehearsal. A timed rehearsal of the judge path on a physical phone browser is still to be done. Decryption from a phone browser has not been confirmed by hand yet.

### Notes on phases that have not run yet

- Rehearsal on a physical phone is the one phase still open. Nothing in this tracker should be read as claiming it has run.
- The spike proved the Zama path on chain 97. The product contracts, the frontend, and the full flow have since been proven on the same chain, as recorded in deployments.json and PRIVACY-EVIDENCE.md.

## One page product brief

### Problem

A borrower can take loans from several lenders at once. Each lender sees only its own loan, so no single lender can tell whether the borrower is already stretched across the market. That blind spot is where double borrowing and quiet over borrowing grow.

The obvious fix, a shared credit bureau, creates a second problem. If every lender can read a borrower's total debt, income, and exposure at rival lenders, the bureau becomes a surveillance tool and a competitive leak. Lenders will not report into it, and borrowers will not consent to it.

### Solution

SealedBureau is a cross lender credit bureau where the numbers stay encrypted. Lenders report each borrower's exposure as ciphertext. The contract keeps an encrypted aggregate of total debt across all lenders. When a lender asks for a credit check, the contract compares the encrypted total against an encrypted global limit and returns only a decision and a utilization band, which only the requesting lender can decrypt.

The lender learns enough to decide: approved or not, and how full the borrower's limit already is, in a coarse band from 1 to 4. The lender does not learn the borrower's total debt, cashflow, or exposure at any other lender.

### How it works, in brief

1. Attestors and lenders lock a 0.01 tBNB bond before attestations and credit checks count. An attestor signs an attestation over a borrower's encrypted monthly cashflow. The contract derives an encrypted global limit of six times that cashflow.
2. Each lender reports its exposure to the borrower as ciphertext. Reporting again replaces that lender's previous figure, so the aggregate stays current without double counting.
3. A lender requests a credit check for a proposed amount. The contract computes the decision and the utilization band on ciphertext and grants decryption of those two derived handles to the requesting lender only.
4. If approved, disbursement moves mock confidential USDT to the borrower and records the new exposure. Repayment reduces the borrower's encrypted debt.

### Why confidentiality is the product, not a feature

Without encryption, this bureau either leaks commercially sensitive data or does not get adopted. With encryption, lenders can check a shared limit without exposing their books to each other, and borrowers get a fair check without publishing their finances. Remove the encryption and the product stops being acceptable to the people who must feed it data.

### What is proven so far

- The product contracts are deployed on BSC testnet, chain 97: SealedBureau `0x63dca947f287075f7c49453d953cfca205600337` and the ConfidentialUSDT mock `0x73d818fec545720ffaebfc42327baac4519eb31f`.
- One full flow ran on chain: signed cashflow attestation, an encrypted limit of 60,000, a first lender approval and disbursement of 20,000, a second lender exposure of 35,000, a further 10,000 request declined by the double borrowing shield, a repayment of 20,000, and the same request approved after repayment. Neither lender saw the other lender figure.
- Anti probing is enforced on chain: at most three checks per lender and borrower each hour, one minute spacing, and whole 1,000 cUSDT buckets. A probe outside those rules was rejected on chain.
- The auditor decrypted only derived handles, the band and a health signal, never an amount.
- One credit check costs about 2.71 million HCU from the official operator price table. The measurement is written out in PRIVACY-EVIDENCE.md.
- Bonded governance is proven on a parallel bureau at 0x68c09f92cc54627ad1209ab54d28035fda292032: slashable attestor and lender bonds, exposure recorded from the official cUSDCMock settlement transfer itself, and a challenged false attestation slashed to zero with the attestor deregistered on chain. Evidence is in governance-proof.json.
- The Judge Proof Room in the live app rechecks twelve receipts against the testnet RPC on every visit, with no wallet needed.
- The frontend wallet flow ran in a real browser with an injected provider: connect, faucet mint, and relayer decryption of an Approved decision with its band.
- The frontend must use a Sepolia client for key verification. That dependency is part of the design and is stated plainly in ARCHITECTURE.md.

### What is not proven yet

- No real lender, attestor, or borrower uses this yet. All demo data is synthetic and labelled as such.
- False attestation and lender under reporting now carry slashable bond cost, and settlement bound exposure removes voluntary reporting from disbursement. Fraud judgment in the deployed demo rests with the arbiter of record. A two of three ArbiterCouncil with timelock and appeal is built and tested for the next deployment, see ARBITER.md. Loans settled entirely outside the bureau can be disputed but not prevented.
- Addresses, timing, relationships, and check frequency stay public. A patient lender can still learn coarse headroom slowly, within the anti probing limits.
- Decryption from a physical phone browser has not been confirmed by hand yet.
- The recorded demo bureau settles in a local mock for stable receipts, and settlement in the official Zama ERC-7984 cUSDCMock is proven through a parallel bureau. A production token, independent council signers, a real lender pilot, probing monitoring, and an independent audit beyond the self audit in SECURITY-AUDIT.md are named mainnet gaps, stated in the app itself.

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

## Outside operator test

On 25 December 2026, maskur ramadhan ran the live app as an outside operator. This is outside operator evidence, not adoption and not a lending institution pilot. Proof Room matched 12 of 12 receipts, and a phone wallet credit check of 1,000 cUSDT on the demo borrower returned Decision #3, Approved, Band C (3), awaiting disbursement and not disbursed. Transaction `0x416e08121ac30f59005bdc74166bd777d85c80b875c5361076f9e39b01b94c8a`. Evidence: https://maskurramadhan.github.io/sealedbureau-evidence-maskur-ramadhan/
