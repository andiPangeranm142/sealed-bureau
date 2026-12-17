# SealedBureau - Brand

## Name

SealedBureau.

The name joins two plain ideas. Sealed says the numbers are closed to view while still in use. Bureau says the product is a shared credit reference across lenders, in the tradition of a credit bureau, rebuilt so the reference does not require reading the underlying figures.

## Name check

A web search on 16 December 2026 informed the choice:

- BlindLedger was found in use by another project, so it was not taken.
- Veil was found in use by other projects, so it was not taken.
- SealedBureau was not found in that search.

This is a search result from that date, not a trademark clearance. It is recorded here so the choice can be rechecked, and it should be rechecked before any public launch beyond this hackathon.

## Positioning

For onchain lenders who need to know whether a borrower is already stretched across the market without exposing their own books or the borrower's finances, SealedBureau is the cross lender credit bureau that checks an encrypted total debt against an encrypted global limit and returns only a decision and a utilization band, unlike a shared plaintext bureau that leaks amounts to every participant or a single lender check that cannot see borrowing elsewhere.

## Tagline

Credit checks without seeing the credit

Six words. It states the product in one breath: the check happens, the credit figures stay unseen.

## Voice traits

- We are plain, not cryptic. Encryption is explained in ordinary words first, with technical terms added only where precision needs them.
- We are exact, not grand. Claims carry a number, a band, a transaction, or a stated limit. If a thing is not proven yet, the copy says so.
- We are calm, not urgent. Credit decisions are serious. The copy does not rush the reader or dress a testnet demo as a live financial service.
- We are candid about edges, not defensive. What stays public, addresses and timing, is stated next to what stays encrypted, in the same breath.
- We are respectful of the borrower, not extractive. The borrower is a person being checked with consent, not a data source to be mined.
- We are specific about state, not vague. Encrypted, pending, approved, not approved, and decrypted each mean one thing and are used consistently.

## Words we use

- sealed, encrypted, ciphertext, handle
- decision, approved, not approved
- utilization band, band 1 to 4
- global limit, attested cashflow, exposure
- requesting lender, attestor, auditor, borrower
- synthetic demo data, mock confidential USDT, BSC testnet
- decrypt, and only ever for the party allowed to decrypt a given handle

## Words we avoid

- Words that promise more privacy than the design gives, such as anonymous, untraceable, or invisible. Addresses and timing stay public, and the copy must not imply otherwise.
- Words that promise a credit outcome, such as guaranteed approval or risk free. The product returns a decision against a stated policy. It does not remove lending risk.
- Words that dress up a testnet demo as production finance, such as live lending, real yield, or production ready without the named gaps beside it.
- Vague praise with no checkable content. If a sentence could describe any product, it is rewritten until it describes this one.
- Internal shorthand in user facing copy. Contract function names belong in ARCHITECTURE.md and the codebase, not on buttons.

## Example copy

### Hero

Headline: Credit checks without seeing the credit

Supporting line: Lenders report borrower exposure as ciphertext. SealedBureau checks the encrypted total against an encrypted limit and returns a decision and a band. No lender sees another lender's book. No one sees the borrower's amounts.

Primary action: Run a credit check

Secondary action: See what stays public

### Buttons

- Run a credit check
- Report exposure
- Attest cashflow
- Decrypt decision
- Execute disbursement
- Repay
- View auditor handles

Buttons name the action and its object. A button never says only Continue or Submit where the step has a real name.

### Empty state

No attestation yet for this borrower. A credit check needs an attested monthly cashflow first, because the global limit is derived from it. Ask a registered attestor to attest, then run the check again.

A second empty state, for a lender with nothing reported:

You have not reported exposure for this borrower. Reporting is encrypted, and other lenders cannot read your figure. Report exposure to include your book in the shared check.

### Error

Attestation rejected. The signature did not match the registered attestor, or the nonce was already used. Nothing was stored. Check the attestor account and sign a fresh attestation.

A second error, for a declined disbursement:

Disbursement not executed. The credit check for this amount was not approved, so no mock confidential USDT moved. Run a new check with a smaller amount to see a fresh decision and band.

Errors say what happened, what did not happen, and what to do next. They never reveal an amount as part of explaining a failure.

### Pitch

Opening line for the pitch, spoken or written:

A borrower can borrow from five lenders and look safe to each one. SealedBureau lets those lenders check one shared limit together, while every amount stays encrypted and each lender sees only a decision and a band.

Closing line:

The bureau works because nobody has to show their books to use it.
