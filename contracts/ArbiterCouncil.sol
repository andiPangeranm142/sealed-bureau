// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title ArbiterCouncil
/// @notice Independent dispute arbiter for SealedBureau fraud cases. Three
/// council signers, two votes decide. A verdict never executes at once: it
/// enters a public timelock during which the challenged party may file an
/// appeal with new evidence, and execution then needs two signers to
/// reaffirm. Bonds are escrowed here, so no single owner key can slash,
/// release, or redirect them.
///
/// Honest scope: this contract removes the single owner as fraud judge.
/// It does not by itself make the signers independent people. Production
/// deployment must seat three genuinely separate signers, for example a
/// lender association representative, an auditor, and a borrower advocate,
/// none of them the bureau operator.
contract ArbiterCouncil {
    uint256 public constant THRESHOLD = 2;
    uint256 public constant SIGNER_COUNT = 3;

    address[3] public signers;
    mapping(address account => bool) public isSigner;
    /// @notice Seconds between a verdict and its execution. Production
    /// deployments should use at least 48 hours so an appeal is realistic.
    uint64 public immutable timelock;

    enum Phase {
        Open,
        VerdictQueued,
        Appealed,
        Executed
    }

    struct Case {
        address challenged;
        address borrower;
        address challenger;
        bytes32 evidenceHash;
        bytes32 appealEvidenceHash;
        uint256 challengedBond;
        uint256 challengerBond;
        uint8 fraudVotes;
        uint8 clearVotes;
        uint8 reaffirmVotes;
        bool fraudVerdict;
        uint64 executeAfter;
        Phase phase;
    }

    Case[] private _cases;
    mapping(uint256 caseId => mapping(address signer => bool)) private _voted;
    mapping(uint256 caseId => mapping(address signer => bool)) private _reaffirmed;
    bool private _paying;

    event CaseOpened(
        uint256 indexed caseId, address indexed challenged, address indexed borrower, address challenger, bytes32 evidenceHash
    );
    event VoteCast(uint256 indexed caseId, address indexed signer, bool fraud);
    event VerdictQueued(uint256 indexed caseId, bool fraudVerdict, uint64 executeAfter);
    event AppealFiled(uint256 indexed caseId, bytes32 appealEvidenceHash);
    event VerdictReaffirmed(uint256 indexed caseId, address indexed signer);
    event CaseExecuted(uint256 indexed caseId, bool fraudVerdict, uint256 slashed);

    error NotSigner();
    error ZeroAddress();
    error DuplicateSigner();
    error CaseNotFound();
    error WrongPhase();
    error AlreadyVoted();
    error TimelockNotElapsed(uint64 executeAfter);
    error AppealNeedsReaffirm();
    error OnlyChallengedCanAppeal();
    error PaymentFailed();
    error BondRequired();

    constructor(address[3] memory council, uint64 timelockSeconds) {
        for (uint256 i = 0; i < SIGNER_COUNT; i++) {
            if (council[i] == address(0)) revert ZeroAddress();
            if (isSigner[council[i]]) revert DuplicateSigner();
            isSigner[council[i]] = true;
            signers[i] = council[i];
        }
        timelock = timelockSeconds;
    }

    /// @notice Open a fraud case. The challenged party bond and the
    /// challenger bond are escrowed in this contract in one call, funded
    /// by whoever carries the case. Evidence itself stays off chain; its
    /// hash is anchored here so the record cannot change after the fact.
    /// Public evidence criteria: a case is upheld only when the evidence
    /// shows a signed attestation or settlement record that contradicts
    /// the reported figure, or a second bureau record for the same loan.
    function openCase(address challenged, address borrower, address challenger, bytes32 evidenceHash)
        external
        payable
        returns (uint256 caseId)
    {
        if (challenged == address(0) || borrower == address(0) || challenger == address(0)) {
            revert ZeroAddress();
        }
        if (msg.value == 0) revert BondRequired();
        // Split the escrow evenly: half stands for the challenged bond,
        // half for the challenger bond. Production wiring moves each
        // party bond from the bureau into this escrow at challenge time.
        uint256 challengerBond = msg.value / 2;
        caseId = _cases.length;
        _cases.push(
            Case({
                challenged: challenged,
                borrower: borrower,
                challenger: challenger,
                evidenceHash: evidenceHash,
                appealEvidenceHash: bytes32(0),
                challengedBond: msg.value - challengerBond,
                challengerBond: challengerBond,
                fraudVotes: 0,
                clearVotes: 0,
                reaffirmVotes: 0,
                fraudVerdict: false,
                executeAfter: 0,
                phase: Phase.Open
            })
        );
        emit CaseOpened(caseId, challenged, borrower, challenger, evidenceHash);
    }

    /// @notice One signer, one vote. The second agreeing vote queues the
    /// verdict and starts the timelock. A single signer can never decide.
    function vote(uint256 caseId, bool fraud) external {
        if (!isSigner[msg.sender]) revert NotSigner();
        Case storage c = _case(caseId);
        if (c.phase != Phase.Open) revert WrongPhase();
        if (_voted[caseId][msg.sender]) revert AlreadyVoted();
        _voted[caseId][msg.sender] = true;
        if (fraud) {
            c.fraudVotes += 1;
        } else {
            c.clearVotes += 1;
        }
        emit VoteCast(caseId, msg.sender, fraud);
        if (c.fraudVotes >= THRESHOLD || c.clearVotes >= THRESHOLD) {
            c.fraudVerdict = c.fraudVotes >= THRESHOLD;
            c.executeAfter = uint64(block.timestamp) + timelock;
            c.phase = Phase.VerdictQueued;
            emit VerdictQueued(caseId, c.fraudVerdict, c.executeAfter);
        }
    }

    /// @notice The challenged party may appeal once during the timelock,
    /// anchoring new evidence. Execution then needs two reaffirmations.
    function appeal(uint256 caseId, bytes32 appealEvidenceHash) external {
        Case storage c = _case(caseId);
        if (msg.sender != c.challenged) revert OnlyChallengedCanAppeal();
        if (c.phase != Phase.VerdictQueued) revert WrongPhase();
        if (block.timestamp >= c.executeAfter) revert WrongPhase();
        c.appealEvidenceHash = appealEvidenceHash;
        c.phase = Phase.Appealed;
        emit AppealFiled(caseId, appealEvidenceHash);
    }

    function reaffirm(uint256 caseId) external {
        if (!isSigner[msg.sender]) revert NotSigner();
        Case storage c = _case(caseId);
        if (c.phase != Phase.Appealed) revert WrongPhase();
        if (_reaffirmed[caseId][msg.sender]) revert AlreadyVoted();
        _reaffirmed[caseId][msg.sender] = true;
        c.reaffirmVotes += 1;
        emit VerdictReaffirmed(caseId, msg.sender);
        if (c.reaffirmVotes >= THRESHOLD) {
            c.phase = Phase.VerdictQueued;
            c.executeAfter = uint64(block.timestamp) + timelock;
            emit VerdictQueued(caseId, c.fraudVerdict, c.executeAfter);
        }
    }

    /// @notice Execute a queued verdict after the timelock. Anyone may
    /// call it; the outcome was fixed by two signer votes. Fraud proven
    /// slashes the challenged bond half to the challenger and half to the
    /// borrower and returns the challenger bond. Cleared returns the
    /// challenged bond and pays the challenger bond to the challenged.
    function execute(uint256 caseId) external {
        Case storage c = _case(caseId);
        if (c.phase == Phase.Appealed) revert AppealNeedsReaffirm();
        if (c.phase != Phase.VerdictQueued) revert WrongPhase();
        if (block.timestamp < c.executeAfter) revert TimelockNotElapsed(c.executeAfter);
        c.phase = Phase.Executed;
        uint256 slashed = 0;
        if (c.fraudVerdict) {
            slashed = c.challengedBond;
            _pay(c.challenger, c.challengerBond + slashed / 2);
            _pay(c.borrower, slashed - slashed / 2);
        } else {
            _pay(c.challenged, c.challengedBond + c.challengerBond);
        }
        emit CaseExecuted(caseId, c.fraudVerdict, slashed);
    }

    function caseCount() external view returns (uint256) {
        return _cases.length;
    }

    function getCase(uint256 caseId)
        external
        view
        returns (
            address challenged,
            address borrower,
            address challenger,
            bytes32 evidenceHash,
            uint8 fraudVotes,
            uint8 clearVotes,
            bool fraudVerdict,
            uint64 executeAfter,
            Phase phase
        )
    {
        Case storage c = _case(caseId);
        return (
            c.challenged,
            c.borrower,
            c.challenger,
            c.evidenceHash,
            c.fraudVotes,
            c.clearVotes,
            c.fraudVerdict,
            c.executeAfter,
            c.phase
        );
    }

    function _case(uint256 caseId) internal view returns (Case storage) {
        if (caseId >= _cases.length) revert CaseNotFound();
        return _cases[caseId];
    }

    function _pay(address to, uint256 amount) internal {
        if (amount == 0) return;
        if (_paying) revert PaymentFailed();
        _paying = true;
        (bool ok,) = payable(to).call{value: amount}("");
        _paying = false;
        if (!ok) revert PaymentFailed();
    }
}
