// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IConfidentialSettlementToken} from "./IConfidentialSettlementToken.sol";

/// @title SealedBureau
/// @notice Confidential cross lender credit bureau. A borrower cashflow
/// attestation sets a global credit limit. Every lender reports its own
/// exposure for a borrower, and the bureau keeps the encrypted total debt
/// across all lenders. A new credit request is approved inside the
/// ciphertext only when it fits the remaining global limit and the
/// utilization band is at most 3, which blocks double borrowing across
/// lenders without any lender seeing another lender exposure.
///
/// Access control is strict. Cashflow, total debt, and per lender exposure
/// handles are never allowed to another lender or to an auditor. The
/// borrower can decrypt its own band, limit, remaining limit, total debt,
/// and health. A lender can decrypt only its own decision outcome, its own
/// band snapshot, and its own exposure. An auditor receives only derived
/// band and health handles, never a raw handle.
contract SealedBureau is ZamaMultiChainConfig {
    /// @notice Largest single amount the bureau tracks, in micro units
    /// (1,000,000 cUSDT at 6 decimals).
    uint64 public constant MAX_AMOUNT = 1_000_000_000_000;

    /// @notice Largest attested monthly cashflow, in micro units. The
    /// global limit is six times cashflow, so this cap keeps the product
    /// at or below MAX_AMOUNT and every later multiplication far from
    /// euint64 overflow.
    uint64 public constant MAX_CASHFLOW = 166_666_666_666;

    uint64 public constant ATTESTATION_MAX_AGE = 30 days;

    /// @notice Anti probing gate. A lender may ask at most this many credit
    /// checks about one borrower inside one window. Binary searching the
    /// approval boundary with varied amounts needs many checks, so the cap
    /// turns a fast probe into a slow, attributable one.
    uint32 public constant MAX_CHECKS_PER_WINDOW = 3;

    /// @notice Length of one anti probing window.
    uint64 public constant CHECK_WINDOW = 1 hours;

    /// @notice Minimum spacing between two checks by the same lender about
    /// the same borrower, inside any window.
    uint64 public constant MIN_CHECK_INTERVAL = 1 minutes;

    /// @notice Approval granularity in micro units (1,000 cUSDT). The
    /// requested amount is rounded down to a whole bucket before the limit
    /// test, so varying the amount inside one bucket cannot move the
    /// decision. Probing resolution is one bucket, never one micro unit.
    uint64 public constant APPROVAL_BUCKET = 1_000_000_000;

    /// @notice Economic bond an attestor must lock before its attestations
    /// count. A proven false attestation slashes the bond, so lying has a
    /// priced cost instead of relying on reputation alone.
    uint256 public constant MIN_ATTESTOR_BOND = 0.01 ether;
    /// @notice Economic bond a lender must lock before credit checks and
    /// disbursements. Proven under reporting slashes the bond.
    uint256 public constant MIN_LENDER_BOND = 0.01 ether;
    /// @notice Bond a challenger locks to open a dispute. Returned when the
    /// challenge is upheld, paid to the challenged party when it fails, so
    /// disputes cannot be spammed for free.
    uint256 public constant CHALLENGE_BOND = 0.002 ether;
    uint64 public constant CHALLENGE_WINDOW = 30 days;

    IConfidentialSettlementToken public immutable token;
    address public immutable owner;

    struct BorrowerState {
        bool registered;
        bool hasCashflow;
        euint64 cashflow;
        euint64 totalDebt;
        euint64 repaidTotal;
        euint64 globalLimit;
        euint64 remainingLimit;
        euint8 band;
        ebool healthy;
    }

    struct Decision {
        address lender;
        address borrower;
        ebool approved;
        euint64 approvedAmount;
        euint8 bandSnapshot;
        bool executed;
    }

    struct AuditorView {
        euint8 band;
        ebool healthy;
    }

    /// @notice Public anti probing counters for one lender and borrower
    /// pair. Counts and timing are public by design, amounts never are.
    struct CheckGate {
        uint64 windowStart;
        uint32 checksInWindow;
        uint64 lastCheckAt;
        uint32 totalChecks;
    }

    mapping(address account => bool) private _lenders;
    mapping(address account => bool) private _attestors;
    mapping(address borrower => BorrowerState) private _borrowers;
    mapping(address borrower => mapping(address lender => euint64 exposure)) private _exposures;
    mapping(address attestor => mapping(uint64 nonce => bool used)) private _usedNonces;
    mapping(address borrower => mapping(address auditor => bool)) private _auditors;
    mapping(address borrower => address[] auditors) private _auditorList;
    mapping(address borrower => mapping(address auditor => AuditorView)) private _auditorViews;
    mapping(address lender => mapping(address borrower => CheckGate)) private _checkGates;

    Decision[] private _decisions;

    struct AttestationRecord {
        address attestor;
        address borrower;
        uint64 issuedAt;
        address challenger;
        bool challenged;
        bool resolved;
        bool fraudProven;
    }

    struct LenderDispute {
        address lender;
        address borrower;
        address challenger;
        bool resolved;
        bool fraudProven;
    }

    AttestationRecord[] private _attestations;
    LenderDispute[] private _lenderDisputes;
    mapping(address account => uint256) private _bonds;
    mapping(address account => uint256) private _openDisputes;
    bool private _paying;

    event LenderRegistered(address indexed lender);
    event AttestorRegistered(address indexed attestor);
    event BorrowerRegistered(address indexed borrower);
    event CashflowAttested(address indexed borrower, address indexed attestor);
    event ExposureReported(address indexed borrower, address indexed lender);
    event RepaymentReported(address indexed borrower, address indexed lender);
    event CreditRequested(uint256 indexed decisionId, address indexed lender, address indexed borrower);
    event DisbursementExecuted(uint256 indexed decisionId, address indexed lender, address indexed borrower);
    event Repaid(address indexed borrower, address indexed lender);
    event AuditorGranted(address indexed borrower, address indexed auditor);
    event AuditorViewRefreshed(address indexed borrower, address indexed auditor);
    event BondStaked(address indexed account, uint256 amount, uint256 totalBond);
    event BondWithdrawn(address indexed account, uint256 amount);
    event AttestationRecorded(uint256 indexed attestationId, address indexed attestor, address indexed borrower);
    event AttestationChallenged(uint256 indexed attestationId, address indexed challenger);
    event AttestationChallengeResolved(uint256 indexed attestationId, bool fraudProven, uint256 slashed);
    event LenderReportDisputed(uint256 indexed disputeId, address indexed lender, address indexed borrower);
    event LenderDisputeResolved(uint256 indexed disputeId, bool fraudProven, uint256 slashed);
    /// @notice Exposure was recorded from the settlement transfer itself,
    /// not from a voluntary lender report.
    event SettlementExposureRecorded(uint256 indexed decisionId, address indexed lender, address indexed borrower);

    error NotOwner();
    error NotLender();
    error NotBorrower();
    error AlreadyRegistered();
    error ZeroAddress();
    error InvalidSignature();
    error AttestorNotRegistered();
    error NonceAlreadyUsed();
    error AttestationFromFuture();
    error AttestationTooOld();
    error DecisionNotFound();
    error NotDecisionLender();
    error DecisionAlreadyExecuted();
    error NotAuditor();
    error CheckRateLimited(uint64 nextAllowedAt);
    error CheckCooldown(uint64 nextAllowedAt);
    error BondTooSmall(uint256 required, uint256 provided);
    error BondLockedByDispute();
    error InsufficientBond();
    error AttestationNotFound();
    error AlreadyChallenged();
    error ChallengeWindowClosed();
    error DisputeNotFound();
    error AlreadyResolved();
    error PaymentFailed();

    constructor(address tokenAddress) {
        if (tokenAddress == address(0)) revert ZeroAddress();
        token = IConfidentialSettlementToken(tokenAddress);
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyLender() {
        if (!_lenders[msg.sender]) revert NotLender();
        _;
    }

    // ------------------------------------------------------------------
    // Registration
    // ------------------------------------------------------------------

    function registerLender(address lender) external onlyOwner {
        if (lender == address(0)) revert ZeroAddress();
        _lenders[lender] = true;
        emit LenderRegistered(lender);
    }

    function registerAttestor(address attestor) external onlyOwner {
        if (attestor == address(0)) revert ZeroAddress();
        _attestors[attestor] = true;
        emit AttestorRegistered(attestor);
    }

    function isLender(address account) external view returns (bool) {
        return _lenders[account];
    }

    function isAttestor(address account) external view returns (bool) {
        return _attestors[account];
    }

    function registerBorrower() external {
        BorrowerState storage state = _borrowers[msg.sender];
        if (state.registered) revert AlreadyRegistered();
        state.registered = true;
        state.cashflow = FHE.asEuint64(0);
        FHE.allowThis(state.cashflow);
        state.totalDebt = FHE.asEuint64(0);
        state.repaidTotal = FHE.asEuint64(0);
        FHE.allowThis(state.repaidTotal);
        FHE.allow(state.repaidTotal, msg.sender);
        _recompute(msg.sender);
        emit BorrowerRegistered(msg.sender);
    }

    function isBorrower(address account) external view returns (bool) {
        return _borrowers[account].registered;
    }

    // ------------------------------------------------------------------
    // Cashflow attestation
    // ------------------------------------------------------------------

    /// @notice Submit a signed cashflow attestation for a borrower. Anyone
    /// may carry the attestation. The signature must come from a registered
    /// attestor and binds this contract, the chain, the borrower, the exact
    /// encrypted cashflow handle, the issue time, and a single use nonce.
    function submitCashflowAttestation(
        address borrower,
        externalEuint64 amount,
        bytes calldata proof,
        uint64 issuedAt,
        uint64 nonce,
        bytes calldata signature
    ) external {
        BorrowerState storage state = _requireBorrower(borrower);
        if (issuedAt > block.timestamp) revert AttestationFromFuture();
        if (uint256(issuedAt) + ATTESTATION_MAX_AGE < block.timestamp) revert AttestationTooOld();

        bytes32 digest = keccak256(
            abi.encodePacked(
                "SealedBureauCashflow",
                address(this),
                block.chainid,
                borrower,
                externalEuint64.unwrap(amount),
                issuedAt,
                nonce
            )
        );
        address signer = _recoverSigner(digest, signature);
        if (signer == address(0)) revert InvalidSignature();
        if (!_attestors[signer]) revert AttestorNotRegistered();
        if (_bonds[signer] < MIN_ATTESTOR_BOND) revert BondTooSmall(MIN_ATTESTOR_BOND, _bonds[signer]);
        if (_usedNonces[signer][nonce]) revert NonceAlreadyUsed();
        _usedNonces[signer][nonce] = true;

        euint64 cashflow = FHE.min(FHE.fromExternal(amount, proof), MAX_CASHFLOW);
        state.cashflow = cashflow;
        state.hasCashflow = true;
        FHE.allowThis(cashflow);
        _recompute(borrower);
        uint256 attestationId = _attestations.length;
        _attestations.push(
            AttestationRecord({
                attestor: signer,
                borrower: borrower,
                issuedAt: issuedAt,
                challenger: address(0),
                challenged: false,
                resolved: false,
                fraudProven: false
            })
        );
        emit AttestationRecorded(attestationId, signer, borrower);
        emit CashflowAttested(borrower, signer);
    }

    // ------------------------------------------------------------------
    // Exposure and repayment reporting
    // ------------------------------------------------------------------

    /// @notice Replace the caller exposure for a borrower. The encrypted
    /// total debt moves by the delta only, guarded so it cannot underflow.
    function reportExposure(address borrower, externalEuint64 amount, bytes calldata proof) external onlyLender {
        BorrowerState storage state = _requireBorrower(borrower);
        euint64 next = FHE.min(FHE.fromExternal(amount, proof), MAX_AMOUNT);
        euint64 previous = _exposureOrZero(borrower, msg.sender);

        euint64 increase = FHE.select(FHE.ge(next, previous), FHE.sub(next, previous), FHE.asEuint64(0));
        euint64 decrease = FHE.select(FHE.lt(next, previous), FHE.sub(previous, next), FHE.asEuint64(0));
        euint64 total = FHE.add(state.totalDebt, increase);
        state.totalDebt = FHE.select(FHE.ge(total, decrease), FHE.sub(total, decrease), FHE.asEuint64(0));

        _storeExposure(borrower, msg.sender, next);
        _recompute(borrower);
        emit ExposureReported(borrower, msg.sender);
    }

    /// @notice Report a repayment that settled outside a bureau
    /// disbursement. Exposure and total debt fall by the actual amount,
    /// bounded by the running exposure.
    function reportRepayment(address borrower, externalEuint64 amount, bytes calldata proof) external onlyLender {
        BorrowerState storage state = _requireBorrower(borrower);
        euint64 requested = FHE.min(FHE.fromExternal(amount, proof), MAX_AMOUNT);
        euint64 exposure = _exposureOrZero(borrower, msg.sender);
        euint64 actual = FHE.min(requested, exposure);

        _storeExposure(borrower, msg.sender, FHE.sub(exposure, actual));
        state.totalDebt =
            FHE.select(FHE.ge(state.totalDebt, actual), FHE.sub(state.totalDebt, actual), FHE.asEuint64(0));
        _addRepaid(borrower, actual);
        _recompute(borrower);
        emit RepaymentReported(borrower, msg.sender);
    }

    // ------------------------------------------------------------------
    // Credit decision and disbursement
    // ------------------------------------------------------------------

    /// @notice Ask whether a new loan fits the borrower remaining global
    /// limit. The answer stays encrypted. Only the requesting lender can
    /// decrypt the outcome and the band snapshot.
    function requestCredit(address borrower, externalEuint64 amount, bytes calldata proof)
        external
        onlyLender
        returns (uint256 decisionId)
    {
        BorrowerState storage state = _requireBorrower(borrower);
        if (_bonds[msg.sender] < MIN_LENDER_BOND) revert BondTooSmall(MIN_LENDER_BOND, _bonds[msg.sender]);
        _enforceCheckGate(msg.sender, borrower);
        euint64 requested = FHE.fromExternal(amount, proof);

        // Round the request down to a whole approval bucket. Amounts that
        // differ inside one bucket produce the same decision, so a lender
        // cannot binary search the exact headroom with fine variations.
        euint64 bucketed = FHE.mul(FHE.div(requested, APPROVAL_BUCKET), APPROVAL_BUCKET);

        ebool fitsLimit = FHE.le(bucketed, state.remainingLimit);
        ebool bandOk = FHE.le(state.band, 3);
        ebool approved = FHE.and(fitsLimit, bandOk);
        euint64 approvedAmount = FHE.select(approved, bucketed, FHE.asEuint64(0));
        euint8 bandSnapshot = _computeBand(state.totalDebt, state.globalLimit, state.hasCashflow);

        FHE.allowThis(approved);
        FHE.allow(approved, msg.sender);
        FHE.allowThis(approvedAmount);
        FHE.allowThis(bandSnapshot);
        FHE.allow(bandSnapshot, msg.sender);

        decisionId = _decisions.length;
        _decisions.push(
            Decision({
                lender: msg.sender,
                borrower: borrower,
                approved: approved,
                approvedAmount: approvedAmount,
                bandSnapshot: bandSnapshot,
                executed: false
            })
        );
        emit CreditRequested(decisionId, msg.sender, borrower);
    }

    /// @notice Disburse an approved decision through the confidential
    /// token. The lender must have set this bureau as token operator. The
    /// actual transferred amount, capped at the lender balance inside the
    /// token, becomes new exposure and total debt.
    function executeDisbursement(uint256 decisionId) external {
        if (decisionId >= _decisions.length) revert DecisionNotFound();
        Decision storage decision = _decisions[decisionId];
        if (decision.lender != msg.sender) revert NotDecisionLender();
        if (decision.executed) revert DecisionAlreadyExecuted();
        decision.executed = true;

        address borrower = decision.borrower;
        BorrowerState storage state = _borrowers[borrower];
        FHE.allowTransient(decision.approvedAmount, address(token));
        euint64 transferred = token.confidentialTransferFrom(msg.sender, borrower, decision.approvedAmount);

        euint64 exposure = _exposureOrZero(borrower, msg.sender);
        // Exposure is bound to the settlement transfer amount returned by
        // the token, never to a number the lender chooses to report.
        _storeExposure(borrower, msg.sender, FHE.add(exposure, transferred));
        state.totalDebt = FHE.add(state.totalDebt, transferred);
        _recompute(borrower);
        emit SettlementExposureRecorded(decisionId, msg.sender, borrower);
        emit DisbursementExecuted(decisionId, msg.sender, borrower);
    }

    /// @notice Repay a lender through the confidential token. The borrower
    /// must have set this bureau as token operator. The actual transferred
    /// amount reduces exposure and total debt, bounded by both.
    function repay(address lender, externalEuint64 amount, bytes calldata proof) external {
        BorrowerState storage state = _requireBorrower(msg.sender);
        if (!_lenders[lender]) revert NotLender();
        euint64 requested = FHE.min(FHE.fromExternal(amount, proof), MAX_AMOUNT);

        FHE.allowTransient(requested, address(token));
        euint64 transferred = token.confidentialTransferFrom(msg.sender, lender, requested);

        euint64 exposure = _exposureOrZero(msg.sender, lender);
        euint64 actual = FHE.min(transferred, exposure);
        _storeExposure(msg.sender, lender, FHE.sub(exposure, actual));
        state.totalDebt =
            FHE.select(FHE.ge(state.totalDebt, actual), FHE.sub(state.totalDebt, actual), FHE.asEuint64(0));
        _addRepaid(msg.sender, actual);
        _recompute(msg.sender);
        emit Repaid(msg.sender, lender);
    }

    // ------------------------------------------------------------------
    // Borrower and decision getters
    // ------------------------------------------------------------------

    function getBand(address borrower) external view returns (euint8) {
        return _borrowers[borrower].band;
    }

    function getGlobalLimit(address borrower) external view returns (euint64) {
        return _borrowers[borrower].globalLimit;
    }

    function getRemainingLimit(address borrower) external view returns (euint64) {
        return _borrowers[borrower].remainingLimit;
    }

    function getTotalDebt(address borrower) external view returns (euint64) {
        return _borrowers[borrower].totalDebt;
    }

    function getHealth(address borrower) external view returns (ebool) {
        return _borrowers[borrower].healthy;
    }

    function getRepaidTotal(address borrower) external view returns (euint64) {
        return _borrowers[borrower].repaidTotal;
    }

    /// @notice Exposure handle for one lender and borrower pair. Only that
    /// lender is allowed to decrypt it.
    function getExposure(address borrower, address lender) external view returns (euint64) {
        return _exposures[borrower][lender];
    }

    function decisionCount() external view returns (uint256) {
        return _decisions.length;
    }

    function getDecision(uint256 decisionId)
        external
        view
        returns (
            address lender,
            address borrower,
            bool executed,
            ebool approved,
            euint64 approvedAmount,
            euint8 bandSnapshot
        )
    {
        if (decisionId >= _decisions.length) revert DecisionNotFound();
        Decision storage decision = _decisions[decisionId];
        return (
            decision.lender,
            decision.borrower,
            decision.executed,
            decision.approved,
            decision.approvedAmount,
            decision.bandSnapshot
        );
    }

    // ------------------------------------------------------------------
    // Anti probing gate
    // ------------------------------------------------------------------

    /// @notice Public counters for one lender and borrower pair, plus the
    /// earliest time the next check will be accepted. Anyone can read the
    /// counters, which makes probing attributable. No amount is exposed.
    function getCheckGate(address lender, address borrower)
        external
        view
        returns (uint32 checksInWindow, uint64 windowStart, uint64 lastCheckAt, uint32 totalChecks, uint64 nextAllowedAt)
    {
        CheckGate storage gate = _checkGates[lender][borrower];
        checksInWindow = gate.checksInWindow;
        windowStart = gate.windowStart;
        lastCheckAt = gate.lastCheckAt;
        totalChecks = gate.totalChecks;
        nextAllowedAt = _nextAllowedAt(gate);
    }

    function _nextAllowedAt(CheckGate storage gate) internal view returns (uint64) {
        uint64 next = 0;
        if (gate.lastCheckAt != 0 && block.timestamp < uint256(gate.lastCheckAt) + MIN_CHECK_INTERVAL) {
            next = gate.lastCheckAt + MIN_CHECK_INTERVAL;
        }
        if (
            gate.checksInWindow >= MAX_CHECKS_PER_WINDOW
                && block.timestamp < uint256(gate.windowStart) + CHECK_WINDOW
        ) {
            uint64 windowEnd = gate.windowStart + CHECK_WINDOW;
            if (windowEnd > next) next = windowEnd;
        }
        return next;
    }

    /// @notice Enforce the per pair rate limit and cooldown, then record
    /// the check. Repeated checks with varied amounts hit the cooldown
    /// first and the window cap second, so a probing run is rejected
    /// on chain instead of quietly narrowing the headroom.
    function _enforceCheckGate(address lender, address borrower) internal {
        CheckGate storage gate = _checkGates[lender][borrower];
        if (gate.windowStart == 0 || block.timestamp >= uint256(gate.windowStart) + CHECK_WINDOW) {
            gate.windowStart = uint64(block.timestamp);
            gate.checksInWindow = 0;
        }
        if (gate.checksInWindow >= MAX_CHECKS_PER_WINDOW) {
            revert CheckRateLimited(gate.windowStart + CHECK_WINDOW);
        }
        if (gate.lastCheckAt != 0 && block.timestamp < uint256(gate.lastCheckAt) + MIN_CHECK_INTERVAL) {
            revert CheckCooldown(gate.lastCheckAt + MIN_CHECK_INTERVAL);
        }
        gate.checksInWindow += 1;
        gate.totalChecks += 1;
        gate.lastCheckAt = uint64(block.timestamp);
    }

    // ------------------------------------------------------------------
    // Auditor derived view
    // ------------------------------------------------------------------

    function grantAuditor(address auditor) external {
        _requireBorrower(msg.sender);
        if (auditor == address(0)) revert ZeroAddress();
        if (!_auditors[msg.sender][auditor]) {
            _auditors[msg.sender][auditor] = true;
            _auditorList[msg.sender].push(auditor);
        }
        emit AuditorGranted(msg.sender, auditor);
    }

    /// @notice Revoke an auditor. The derived view handles already shared
    /// stay decryptable, which FHE ACL cannot undo, but no fresh view is
    /// produced for a revoked auditor and the borrower refresh loop
    /// skips them.
    function revokeAuditor(address auditor) external {
        _requireBorrower(msg.sender);
        _auditors[msg.sender][auditor] = false;
    }

    function isAuditor(address borrower, address auditor) external view returns (bool) {
        return _auditors[borrower][auditor];
    }

    /// @notice Refresh the derived auditor view. The borrower refreshes
    /// every granted auditor. An auditor refreshes only its own view. The
    /// derived band and health are fresh handles allowed only to that
    /// auditor. Raw cashflow, debt, limit, and exposure handles are never
    /// shared with an auditor.
    function refreshAuditorView(address borrower) external {
        BorrowerState storage state = _requireBorrower(borrower);
        if (msg.sender == borrower) {
            address[] storage auditors = _auditorList[borrower];
            for (uint256 i = 0; i < auditors.length; i++) {
                if (_auditors[borrower][auditors[i]]) {
                    _refreshAuditor(borrower, auditors[i], state);
                }
            }
        } else if (_auditors[borrower][msg.sender]) {
            _refreshAuditor(borrower, msg.sender, state);
        } else {
            revert NotAuditor();
        }
    }

    function getAuditorBand(address borrower, address auditor) external view returns (euint8) {
        return _auditorViews[borrower][auditor].band;
    }

    function getAuditorHealth(address borrower, address auditor) external view returns (ebool) {
        return _auditorViews[borrower][auditor].healthy;
    }


    // ------------------------------------------------------------------
    // Bonds, disputes, and slashing
    // ------------------------------------------------------------------

    /// @notice Lock native bond. Attestors and lenders stake before their
    /// attestations, checks, and disbursements count.
    function stakeBond() external payable {
        if (msg.value == 0) revert BondTooSmall(1, 0);
        _bonds[msg.sender] += msg.value;
        emit BondStaked(msg.sender, msg.value, _bonds[msg.sender]);
    }

    function withdrawBond(uint256 amount) external {
        if (_openDisputes[msg.sender] != 0) revert BondLockedByDispute();
        if (amount > _bonds[msg.sender]) revert InsufficientBond();
        _bonds[msg.sender] -= amount;
        _pay(msg.sender, amount);
        emit BondWithdrawn(msg.sender, amount);
    }

    function bondOf(address account) external view returns (uint256) {
        return _bonds[account];
    }

    function attestationCount() external view returns (uint256) {
        return _attestations.length;
    }

    function getAttestation(uint256 attestationId)
        external
        view
        returns (address attestor, address borrower, uint64 issuedAt, bool challenged, bool resolved, bool fraudProven)
    {
        if (attestationId >= _attestations.length) revert AttestationNotFound();
        AttestationRecord storage record = _attestations[attestationId];
        return (record.attestor, record.borrower, record.issuedAt, record.challenged, record.resolved, record.fraudProven);
    }

    /// @notice Challenge an attestation as false. The challenger locks the
    /// challenge bond. An auditor can challenge from the derived band and
    /// health view alone, without ever seeing raw cashflow.
    function challengeAttestation(uint256 attestationId) external payable {
        if (attestationId >= _attestations.length) revert AttestationNotFound();
        if (msg.value < CHALLENGE_BOND) revert BondTooSmall(CHALLENGE_BOND, msg.value);
        AttestationRecord storage record = _attestations[attestationId];
        if (record.challenged) revert AlreadyChallenged();
        if (block.timestamp > uint256(record.issuedAt) + CHALLENGE_WINDOW) revert ChallengeWindowClosed();
        record.challenged = true;
        record.challenger = msg.sender;
        _openDisputes[record.attestor] += 1;
        emit AttestationChallenged(attestationId, msg.sender);
        if (msg.value > CHALLENGE_BOND) _pay(msg.sender, msg.value - CHALLENGE_BOND);
    }

    /// @notice Resolve a challenged attestation. The owner acts as arbiter
    /// of record for this deployment. Fraud proven slashes the whole
    /// attestor bond, half to the challenger and half to the borrower,
    /// returns the challenge bond, and deregisters the attestor. A failed
    /// challenge pays its bond to the attestor.
    function resolveAttestationChallenge(uint256 attestationId, bool fraudProven) external onlyOwner {
        if (attestationId >= _attestations.length) revert AttestationNotFound();
        AttestationRecord storage record = _attestations[attestationId];
        if (!record.challenged || record.resolved) revert AlreadyResolved();
        record.resolved = true;
        record.fraudProven = fraudProven;
        _openDisputes[record.attestor] -= 1;
        uint256 slashed = 0;
        if (fraudProven) {
            slashed = _bonds[record.attestor];
            _bonds[record.attestor] = 0;
            _attestors[record.attestor] = false;
            _pay(record.challenger, CHALLENGE_BOND + slashed / 2);
            _pay(record.borrower, slashed - slashed / 2);
        } else {
            _pay(record.attestor, CHALLENGE_BOND);
        }
        emit AttestationChallengeResolved(attestationId, fraudProven, slashed);
    }

    /// @notice Dispute a lender for under reporting exposure settled
    /// outside the bureau. Settlement through the bureau records exposure
    /// automatically, so this path covers loans a lender tried to keep
    /// off the bureau entirely.
    function disputeLenderReport(address lender, address borrower) external payable returns (uint256 disputeId) {
        if (!_lenders[lender]) revert NotLender();
        _requireBorrower(borrower);
        if (msg.value < CHALLENGE_BOND) revert BondTooSmall(CHALLENGE_BOND, msg.value);
        disputeId = _lenderDisputes.length;
        _lenderDisputes.push(
            LenderDispute({lender: lender, borrower: borrower, challenger: msg.sender, resolved: false, fraudProven: false})
        );
        _openDisputes[lender] += 1;
        emit LenderReportDisputed(disputeId, lender, borrower);
        if (msg.value > CHALLENGE_BOND) _pay(msg.sender, msg.value - CHALLENGE_BOND);
    }

    function resolveLenderDispute(uint256 disputeId, bool fraudProven) external onlyOwner {
        if (disputeId >= _lenderDisputes.length) revert DisputeNotFound();
        LenderDispute storage dispute = _lenderDisputes[disputeId];
        if (dispute.resolved) revert AlreadyResolved();
        dispute.resolved = true;
        dispute.fraudProven = fraudProven;
        _openDisputes[dispute.lender] -= 1;
        uint256 slashed = 0;
        if (fraudProven) {
            slashed = _bonds[dispute.lender];
            _bonds[dispute.lender] = 0;
            _lenders[dispute.lender] = false;
            _pay(dispute.challenger, CHALLENGE_BOND + slashed / 2);
            _pay(dispute.borrower, slashed - slashed / 2);
        } else {
            _pay(dispute.lender, CHALLENGE_BOND);
        }
        emit LenderDisputeResolved(disputeId, fraudProven, slashed);
    }

    function _pay(address to, uint256 amount) internal {
        if (amount == 0) return;
        if (_paying) revert PaymentFailed();
        _paying = true;
        (bool ok,) = payable(to).call{value: amount}("");
        _paying = false;
        if (!ok) revert PaymentFailed();
    }

    // ------------------------------------------------------------------
    // Internal accounting
    // ------------------------------------------------------------------

    function _refreshAuditor(address borrower, address auditor, BorrowerState storage state) internal {
        euint8 band = _computeBand(state.totalDebt, state.globalLimit, state.hasCashflow);
        ebool healthy = FHE.le(state.totalDebt, state.globalLimit);
        FHE.allowThis(band);
        FHE.allow(band, auditor);
        FHE.allowThis(healthy);
        FHE.allow(healthy, auditor);
        _auditorViews[borrower][auditor] = AuditorView({band: band, healthy: healthy});
        emit AuditorViewRefreshed(borrower, auditor);
    }

    /// @notice Recompute limit, band, remaining limit, and health from the
    /// encrypted cashflow and total debt. Utilization bands use cross
    /// multiplication instead of ciphertext division. Every branch is a
    /// select on an encrypted condition.
    function _recompute(address borrower) internal {
        BorrowerState storage state = _borrowers[borrower];
        euint64 limit = FHE.min(FHE.mul(state.cashflow, 6), MAX_AMOUNT);
        euint8 band = _computeBand(state.totalDebt, limit, state.hasCashflow);
        euint64 remaining =
            FHE.select(FHE.lt(state.totalDebt, limit), FHE.sub(limit, state.totalDebt), FHE.asEuint64(0));
        ebool healthy = FHE.le(state.totalDebt, limit);

        state.globalLimit = limit;
        state.band = band;
        state.remainingLimit = remaining;
        state.healthy = healthy;

        FHE.allowThis(limit);
        FHE.allow(limit, borrower);
        FHE.allowThis(band);
        FHE.allow(band, borrower);
        FHE.allowThis(remaining);
        FHE.allow(remaining, borrower);
        FHE.allowThis(state.totalDebt);
        FHE.allow(state.totalDebt, borrower);
        FHE.allowThis(healthy);
        FHE.allow(healthy, borrower);
    }

    function _computeBand(euint64 totalDebt, euint64 limit, bool hasCashflow) internal returns (euint8) {
        if (!hasCashflow) return FHE.asEuint8(4);
        euint8 band = FHE.asEuint8(4);
        band = FHE.select(FHE.le(totalDebt, limit), FHE.asEuint8(3), band);
        band = FHE.select(FHE.le(FHE.mul(totalDebt, 2), limit), FHE.asEuint8(2), band);
        band = FHE.select(FHE.le(FHE.mul(totalDebt, 4), limit), FHE.asEuint8(1), band);
        return band;
    }

    function _exposureOrZero(address borrower, address lender) internal returns (euint64) {
        euint64 exposure = _exposures[borrower][lender];
        if (!FHE.isInitialized(exposure)) {
            exposure = FHE.asEuint64(0);
            _storeExposure(borrower, lender, exposure);
        }
        return exposure;
    }

    function _storeExposure(address borrower, address lender, euint64 exposure) internal {
        _exposures[borrower][lender] = exposure;
        FHE.allowThis(exposure);
        FHE.allow(exposure, lender);
    }

    function _addRepaid(address borrower, euint64 actual) internal {
        BorrowerState storage state = _borrowers[borrower];
        state.repaidTotal = FHE.add(state.repaidTotal, actual);
        FHE.allowThis(state.repaidTotal);
        FHE.allow(state.repaidTotal, borrower);
    }

    function _requireBorrower(address borrower) internal view returns (BorrowerState storage state) {
        state = _borrowers[borrower];
        if (!state.registered) revert NotBorrower();
    }

    function _recoverSigner(bytes32 digest, bytes calldata signature) internal pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        // Reject malleable signatures: s must sit in the lower half order.
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) {
            return address(0);
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        bytes32 ethSignedDigest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", digest));
        return ecrecover(ethSignedDigest, v, r, s);
    }
}
