// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {AccessControlEnumerable} from "@openzeppelin/contracts/access/extensions/AccessControlEnumerable.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

import {IAttendanceRegistry} from "./interfaces/IAttendanceRegistry.sol";
import {DecayMath} from "./libraries/DecayMath.sol";

/// @title AttendanceRegistry
/// @notice Officers run meetings and a relay mints soulbound attendance tokens (ATs). Once one
///         officer closes a session and a different officer confirms it, every AT in it is worth
///         `STANDING_PER_ATTENDANCE`, decaying by half every `HALF_LIFE`. Standing is the sum of
///         those decayed values and is read straight from the ATs, so there is no second token,
///         no checkpoint and no credit step.
/// @dev Standing is the voting power (`IVotes`). Past values are stable because a session's
///      tokens cannot change after it closes, and it counts only from its confirmation time
///      until it is voided (if ever). At most one session counts per `SESSION_WINDOW`.
///      `DEFAULT_ADMIN_ROLE` is the Timelock alone and cannot move. `ADMIN_ROLE` (officers, at
///      least two) and `RELAY_ROLE` change only through governance. Tokens are minted without
///      the receiver hook, so a contract recipient cannot revert a batch.
contract AttendanceRegistry is IAttendanceRegistry, ERC1155, AccessControlEnumerable {
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant RELAY_ROLE = keccak256("RELAY_ROLE");

    /// @notice Standing from one confirmed attendance, in 18-decimal fixed point.
    uint256 public constant STANDING_PER_ATTENDANCE = 10e18;
    uint16 public constant MAX_ATTENDEES = 300;
    uint256 public constant MAX_MINT_BATCH = 200;
    uint256 public constant MIN_OFFICERS = 2;
    uint256 public constant MIN_HALF_LIFE = 30 days;
    uint256 public constant MAX_HALF_LIFE = 3650 days;
    uint64 public constant PAUSE_DURATION = 14 days;
    uint256 public constant PAUSE_COOLDOWN = 30 days;
    /// @notice At most one session earns Standing per window, club-wide.
    uint256 public constant SESSION_WINDOW = 12 hours;

    address public immutable TIMELOCK;
    /// @notice Seconds for Standing to halve. Fixed at deployment so history never changes.
    uint256 public immutable HALF_LIFE;

    /// @dev Counted sessions (confirmed, outside the window, at least one attendee), in
    ///      confirmation order. `voidedAt == 0` means never voided.
    struct Confirmation {
        uint256 sessionId;
        uint48 at;
        uint16 count;
        uint48 voidedAt;
    }

    string private s_baseCid;
    mapping(uint256 sessionId => Session) private s_sessions;
    mapping(uint256 sessionId => SignOff) private s_signOffs;
    Confirmation[] private s_confirmations;
    /// @dev Index into `s_confirmations` plus one; 0 means the session is not counted.
    mapping(uint256 sessionId => uint256) private s_confirmationSlot;
    uint48 private s_lastCountedAt;
    uint64 private s_pausedUntil;
    address private s_unpauseApprover;
    mapping(address officer => uint256) private s_lastPauseAt;

    constructor(address timelock, address[] memory officers, address relay, string memory baseCid, uint256 halfLife)
        ERC1155("")
    {
        if (timelock == address(0) || relay == address(0)) revert ZeroAddress();
        if (halfLife < MIN_HALF_LIFE || halfLife > MAX_HALF_LIFE) revert InvalidHalfLife();
        TIMELOCK = timelock;
        HALF_LIFE = halfLife;
        s_baseCid = baseCid;
        _grantRole(DEFAULT_ADMIN_ROLE, timelock);
        _grantRole(RELAY_ROLE, relay);
        for (uint256 i = 0; i < officers.length; ++i) {
            _grantRole(ADMIN_ROLE, officers[i]);
        }
        // Duplicates collapse into one member, so count the role rather than the array.
        if (getRoleMemberCount(ADMIN_ROLE) < MIN_OFFICERS) revert OfficerFloor();
    }

    modifier onlyOfficerOrTimelock() {
        if (msg.sender != TIMELOCK && !hasRole(ADMIN_ROLE, msg.sender)) {
            revert NotOfficerOrTimelock(msg.sender);
        }
        _;
    }

    // -------------------------------------------------------------------------
    // Sessions (officers)
    // -------------------------------------------------------------------------

    /// @notice Opens a session. There are no time limits: it stays open until closed.
    /// @param maxAttendees Cap on tokens for this session, chosen by the organizer.
    /// @param metadataCid Optional IPFS CID of this session's metadata JSON.
    function createSession(
        uint256 id,
        uint64 date,
        string calldata name,
        string calldata semester,
        uint16 maxAttendees,
        string calldata metadataCid
    ) external onlyRole(ADMIN_ROLE) {
        if (date == 0) revert InvalidDate();
        if (maxAttendees == 0 || maxAttendees > MAX_ATTENDEES) revert InvalidMaxAttendees();
        if (s_sessions[id].date != 0) revert SessionAlreadyExists();
        s_sessions[id] = Session({
            date: date, maxAttendees: maxAttendees, minted: 0, name: name, semester: semester, metadataCid: metadataCid
        });
        emit SessionCreated(id, date, name, semester, maxAttendees, msg.sender);
        if (bytes(metadataCid).length != 0) {
            emit SessionMetadataUpdated(id, metadataCid);
            // False positive: `uri` reads this contract's own storage.
            // forge-lint: disable-next-line(reentrancy-events)
            emit URI(uri(id), id);
        }
    }

    // -------------------------------------------------------------------------
    // Minting (relay)
    // -------------------------------------------------------------------------

    /// @notice Mints one attendance token; reverts if the account already holds it.
    function mint(address to, uint256 sessionId) external onlyRole(RELAY_ROLE) {
        Session storage session = _requireMintable(sessionId);
        if (to == address(0)) revert InvalidRecipient();
        if (balanceOf(to, sessionId) != 0) revert AlreadyCheckedIn();
        if (session.minted >= session.maxAttendees) revert SessionFull();
        ++session.minted;
        _mintAttendance(to, sessionId);
    }

    /// @notice Mints to many accounts, skipping (with an event) any that cannot receive one,
    ///         so a single bad entry never reverts the batch.
    function mintBatch(address[] calldata to, uint256 sessionId) external onlyRole(RELAY_ROLE) {
        if (to.length > MAX_MINT_BATCH) revert BatchTooLarge();
        Session storage session = _requireMintable(sessionId);
        uint16 minted = session.minted;
        uint16 max = session.maxAttendees;
        for (uint256 i = 0; i < to.length; ++i) {
            address account = to[i];
            if (account == address(0)) {
                emit TokenMintSkipped(account, sessionId, SkipReason.InvalidRecipient);
            } else if (balanceOf(account, sessionId) != 0) {
                emit TokenMintSkipped(account, sessionId, SkipReason.AlreadyCheckedIn);
            } else if (minted >= max) {
                emit TokenMintSkipped(account, sessionId, SkipReason.SessionFull);
            } else {
                ++minted;
                _mintAttendance(account, sessionId);
            }
        }
        session.minted = minted;
    }

    // -------------------------------------------------------------------------
    // Two-officer sign-off
    // -------------------------------------------------------------------------

    /// @notice Step 1: stops minting. The session is Pending and counts for nothing yet.
    function closeSession(uint256 id) external onlyRole(ADMIN_ROLE) {
        Session storage session = _requireOpen(id);
        s_signOffs[id] = SignOff({closer: msg.sender, confirmedAt: 0, count: session.minted, status: Status.Pending});
        emit SessionClosed(id, msg.sender, session.minted);
    }

    /// @notice Step 2: a different officer (or the Timelock) approves the session. Every token
    ///         in it counts toward Standing from now on, unless another session already counted
    ///         within the last `SESSION_WINDOW`. Then it is still Confirmed but counts for
    ///         nothing, and `SessionNotCounted` is emitted. Empty sessions never use the window.
    function confirmSession(uint256 id) external onlyOfficerOrTimelock {
        SignOff storage signOff = s_signOffs[id];
        if (signOff.status != Status.Pending) revert NotPending();
        if (msg.sender == signOff.closer) revert SameOfficer();
        // Safe: timestamps fit in 48 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint48 confirmedAt = uint48(block.timestamp);
        uint16 count = signOff.count;
        signOff.confirmedAt = confirmedAt;
        signOff.status = Status.Confirmed;
        emit SessionConfirmed(id, msg.sender, confirmedAt, count);
        if (count == 0) return;
        uint48 last = s_lastCountedAt;
        if (last != 0 && block.timestamp < uint256(last) + SESSION_WINDOW) {
            // Safe: 12 hours added to a 48-bit timestamp still fits in 48 bits.
            // forge-lint: disable-next-line(unsafe-typecast)
            emit SessionNotCounted(id, last + uint48(SESSION_WINDOW));
            return;
        }
        // `SessionConfirmed` (emitted above) records when the window restarts.
        // forge-lint: disable-next-line(missing-events-arithmetic)
        s_lastCountedAt = confirmedAt;
        s_confirmations.push(Confirmation({sessionId: id, at: confirmedAt, count: count, voidedAt: 0}));
        s_confirmationSlot[id] = s_confirmations.length;
    }

    /// @notice Governance only (the Timelock). Stops a counted session from counting from now
    ///         on. Votes at earlier timepoints still include it, so snapshots never change.
    ///         The window it used stays used.
    function voidSession(uint256 id) external {
        if (msg.sender != TIMELOCK) revert NotTimelock(msg.sender);
        SignOff storage signOff = s_signOffs[id];
        if (signOff.status != Status.Confirmed) revert NotConfirmed();
        uint256 slot = s_confirmationSlot[id];
        if (slot == 0) revert NothingToVoid();
        // Safe: timestamps fit in 48 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint48 voidedAt = uint48(block.timestamp);
        signOff.status = Status.Voided;
        s_confirmations[slot - 1].voidedAt = voidedAt;
        emit SessionVoided(id, msg.sender, voidedAt);
    }

    /// @notice Voids a Pending session for good: it never counts. Tokens remain.
    function rejectSession(uint256 id) external onlyOfficerOrTimelock {
        SignOff storage signOff = s_signOffs[id];
        if (signOff.status != Status.Pending) revert NotPending();
        signOff.status = Status.Rejected;
        emit SessionRejected(id, msg.sender);
    }

    // -------------------------------------------------------------------------
    // Metadata (officers)
    // -------------------------------------------------------------------------

    function setBaseCid(string calldata baseCid) external onlyRole(ADMIN_ROLE) {
        emit BaseCidUpdated(s_baseCid, baseCid);
        s_baseCid = baseCid;
    }

    function setSessionMetadata(uint256 id, string calldata cid) external onlyRole(ADMIN_ROLE) {
        if (s_sessions[id].date == 0) revert SessionDoesNotExist();
        s_sessions[id].metadataCid = cid;
        emit SessionMetadataUpdated(id, cid);
        // False positive: `uri` reads this contract's own storage.
        // forge-lint: disable-next-line(reentrancy-events)
        emit URI(uri(id), id);
    }

    // -------------------------------------------------------------------------
    // Pause (blocks minting only)
    // -------------------------------------------------------------------------

    /// @notice Stops minting for 14 days. Each officer may do this once per 30 days.
    function pauseMinting() external onlyRole(ADMIN_ROLE) {
        uint256 availableAt = nextPauseAt(msg.sender);
        if (block.timestamp < availableAt) revert PauseCooldown(availableAt);
        s_lastPauseAt[msg.sender] = block.timestamp;
        // Safe: timestamps fit in 64 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 until = uint64(block.timestamp) + PAUSE_DURATION;
        s_pausedUntil = until;
        delete s_unpauseApprover;
        emit MintingPaused(msg.sender, until);
    }

    /// @notice Ends a pause early. The Timelock does it alone; officers need two of them:
    ///         the first call records an approval and the second, by another officer, unpauses.
    function unpauseMinting() external onlyOfficerOrTimelock {
        if (block.timestamp >= s_pausedUntil) revert MintingNotPaused();
        if (msg.sender != TIMELOCK) {
            address approver = s_unpauseApprover;
            if (approver == msg.sender) revert AlreadyApproved();
            // An approval lapses if its officer has since been removed.
            if (approver == address(0) || !hasRole(ADMIN_ROLE, approver)) {
                s_unpauseApprover = msg.sender;
                emit UnpauseApproved(msg.sender);
                return;
            }
        }
        s_pausedUntil = 0;
        delete s_unpauseApprover;
        emit MintingUnpaused(msg.sender);
    }

    // -------------------------------------------------------------------------
    // Standing and voting (IVotes)
    // -------------------------------------------------------------------------

    /// @notice Current Standing: 10 per confirmed attendance, halved every `HALF_LIFE`.
    function standingOf(address account) external view returns (uint256) {
        return _standing(account, block.timestamp);
    }

    /// @notice Sum of every member's current Standing.
    function totalStanding() external view returns (uint256) {
        return _total(block.timestamp);
    }

    function clock() public view returns (uint48) {
        // Safe: timestamps fit in 48 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint48(block.timestamp);
    }

    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() public pure returns (string memory) {
        return "mode=timestamp";
    }

    function getVotes(address account) external view returns (uint256) {
        return _standing(account, block.timestamp);
    }

    function getPastVotes(address account, uint256 timepoint) external view returns (uint256) {
        _requirePast(timepoint);
        return _standing(account, timepoint);
    }

    function getPastTotalSupply(uint256 timepoint) external view returns (uint256) {
        _requirePast(timepoint);
        return _total(timepoint);
    }

    /// @notice Everyone votes with their own Standing; it cannot be delegated.
    function delegates(address account) external pure returns (address) {
        return account;
    }

    function delegate(address) external pure {
        revert DelegationDisabled();
    }

    function delegateBySig(address, uint256, uint256, uint8, bytes32, bytes32) external pure {
        revert DelegationDisabled();
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function uri(uint256 id) public view override returns (string memory) {
        string memory cid = s_sessions[id].metadataCid;
        if (bytes(cid).length != 0) return string.concat("ipfs://", cid);
        return string.concat("ipfs://", s_baseCid, "/", Strings.toString(id), ".json");
    }

    function getSession(uint256 id) external view returns (Session memory) {
        return s_sessions[id];
    }

    function getSignOff(uint256 id) external view returns (SignOff memory) {
        return s_signOffs[id];
    }

    function pausedUntil() external view returns (uint64) {
        return s_pausedUntil;
    }

    /// @notice Earliest time another session can earn Standing (0 if one can now).
    function nextCountedSessionAt() external view returns (uint256) {
        uint256 last = s_lastCountedAt;
        return last == 0 ? 0 : last + SESSION_WINDOW;
    }

    /// @notice Earliest time `officer` may pause again (0 if they never have).
    function nextPauseAt(address officer) public view returns (uint256) {
        uint256 last = s_lastPauseAt[officer];
        return last == 0 ? 0 : last + PAUSE_COOLDOWN;
    }

    /// @notice Officer whose unpause approval is waiting for a second one.
    function unpauseApprover() external view returns (address) {
        return s_unpauseApprover;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC1155, AccessControlEnumerable)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    // -------------------------------------------------------------------------
    // Soulbound and role locks
    // -------------------------------------------------------------------------

    function setApprovalForAll(address, bool) public pure override {
        revert Soulbound();
    }

    function _update(address from, address to, uint256[] memory ids, uint256[] memory values) internal override {
        if (from != address(0)) revert Soulbound();
        super._update(from, to, ids, values);
    }

    function _grantRole(bytes32 role, address account) internal override returns (bool) {
        if (role == DEFAULT_ADMIN_ROLE && account != TIMELOCK) revert AdminLocked();
        // Neither can act as a second person, yet each would count toward the officer floor.
        if (role == ADMIN_ROLE && (account == address(0) || account == TIMELOCK)) revert InvalidOfficer(account);
        return super._grantRole(role, account);
    }

    /// @dev Covers both `revokeRole` and `renounceRole`.
    function _revokeRole(bytes32 role, address account) internal override returns (bool) {
        if (role == DEFAULT_ADMIN_ROLE && account == TIMELOCK) revert AdminLocked();
        if (role == ADMIN_ROLE && hasRole(role, account) && getRoleMemberCount(role) <= MIN_OFFICERS) {
            revert OfficerFloor();
        }
        return super._revokeRole(role, account);
    }

    // -------------------------------------------------------------------------
    // Internals
    // -------------------------------------------------------------------------

    /// @dev Walks confirmed sessions up to `timepoint` (they are stored in time order), so the
    ///      cost grows with the number of confirmed sessions. See `Gas.t.sol`.
    function _standing(address account, uint256 timepoint) private view returns (uint256 total) {
        uint256 length = s_confirmations.length;
        for (uint256 i = 0; i < length; ++i) {
            Confirmation memory c = s_confirmations[i];
            if (c.at > timepoint) break;
            if (c.voidedAt != 0 && timepoint >= c.voidedAt) continue;
            if (balanceOf(account, c.sessionId) == 0) continue;
            total += _decayed(timepoint - c.at);
        }
    }

    /// @dev Every attendee of a session decays identically, so this equals the sum of their
    ///      individual standings exactly.
    function _total(uint256 timepoint) private view returns (uint256 total) {
        uint256 length = s_confirmations.length;
        for (uint256 i = 0; i < length; ++i) {
            Confirmation memory c = s_confirmations[i];
            if (c.at > timepoint) break;
            if (c.voidedAt != 0 && timepoint >= c.voidedAt) continue;
            total += uint256(c.count) * _decayed(timepoint - c.at);
        }
    }

    function _decayed(uint256 elapsed) private view returns (uint256) {
        // Safe: 10e18 fits in 128 bits.
        // forge-lint: disable-next-line(unsafe-typecast)
        return DecayMath.decay(uint128(STANDING_PER_ATTENDANCE), elapsed, HALF_LIFE);
    }

    function _requirePast(uint256 timepoint) private view {
        uint48 current = clock();
        if (timepoint >= current) revert FutureLookup(timepoint, current);
    }

    function _requireOpen(uint256 id) private view returns (Session storage session) {
        session = s_sessions[id];
        if (session.date == 0) revert SessionDoesNotExist();
        if (s_signOffs[id].status != Status.Open) revert SessionNotOpen();
    }

    function _requireMintable(uint256 id) private view returns (Session storage session) {
        if (block.timestamp < s_pausedUntil) revert MintingIsPaused(s_pausedUntil);
        return _requireOpen(id);
    }

    /// @dev Calls `_update` directly, skipping the ERC-1155 receiver hook.
    function _mintAttendance(address to, uint256 sessionId) private {
        uint256[] memory ids = new uint256[](1);
        uint256[] memory values = new uint256[](1);
        ids[0] = sessionId;
        values[0] = 1;
        _update(address(0), to, ids, values);
        emit TokenMinted(to, sessionId);
    }
}
