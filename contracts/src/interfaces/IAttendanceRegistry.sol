// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC5805} from "@openzeppelin/contracts/interfaces/IERC5805.sol";

/// @notice Soulbound attendance tokens that double as voting power ("Standing").
/// @dev Implements `IVotes` so the Governor can read Standing directly. Delegation is disabled.
interface IAttendanceRegistry is IERC5805 {
    enum SkipReason {
        InvalidRecipient,
        AlreadyCheckedIn,
        SessionFull
    }

    /// @dev `Open` sessions accept mints. A session counts toward Standing only once `Confirmed`.
    enum Status {
        Open,
        Pending,
        Confirmed,
        Rejected,
        Voided
    }

    /// @dev `date == 0` means the session does not exist.
    struct Session {
        uint64 date;
        uint16 maxAttendees;
        uint16 minted;
        string name;
        string semester;
        string metadataCid;
    }

    struct SignOff {
        address closer;
        uint48 confirmedAt;
        uint16 count;
        Status status;
    }

    event SessionCreated(
        uint256 indexed sessionId,
        uint64 date,
        string name,
        string semester,
        uint16 maxAttendees,
        address indexed createdBy
    );
    event TokenMinted(address indexed to, uint256 indexed sessionId);
    event TokenMintSkipped(address indexed to, uint256 indexed sessionId, SkipReason reason);
    event SessionClosed(uint256 indexed sessionId, address indexed closer, uint16 count);
    event SessionConfirmed(uint256 indexed sessionId, address indexed confirmer, uint48 confirmedAt, uint16 count);
    event SessionNotCounted(uint256 indexed sessionId, uint48 windowEndsAt);
    event SessionVoided(uint256 indexed sessionId, address indexed caller, uint48 voidedAt);
    event SessionRejected(uint256 indexed sessionId, address indexed rejecter);
    event BaseCidUpdated(string oldCid, string newCid);
    event SessionMetadataUpdated(uint256 indexed sessionId, string cid);
    event MintingPaused(address indexed officer, uint64 pausedUntil);
    event UnpauseApproved(address indexed officer);
    event MintingUnpaused(address indexed caller);

    error Soulbound();
    error ZeroAddress();
    error AdminLocked();
    error OfficerFloor();
    error InvalidOfficer(address account);
    error InvalidHalfLife();
    error InvalidDate();
    error InvalidMaxAttendees();
    error SessionAlreadyExists();
    error SessionDoesNotExist();
    error SessionNotOpen();
    error SessionFull();
    error AlreadyCheckedIn();
    error InvalidRecipient();
    error BatchTooLarge();
    error NotOfficerOrTimelock(address caller);
    error NotPending();
    error NotTimelock(address caller);
    error NotConfirmed();
    error NothingToVoid();
    error SameOfficer();
    error MintingIsPaused(uint64 pausedUntil);
    error MintingNotPaused();
    error PauseCooldown(uint256 availableAt);
    error AlreadyApproved();
    error DelegationDisabled();
    error FutureLookup(uint256 timepoint, uint48 clock);

    function createSession(
        uint256 id,
        uint64 date,
        string calldata name,
        string calldata semester,
        uint16 maxAttendees,
        string calldata metadataCid
    ) external;
    function mint(address to, uint256 sessionId) external;
    function mintBatch(address[] calldata to, uint256 sessionId) external;
    function closeSession(uint256 id) external;
    function confirmSession(uint256 id) external;
    function rejectSession(uint256 id) external;
    function voidSession(uint256 id) external;
    function setBaseCid(string calldata baseCid) external;
    function setSessionMetadata(uint256 id, string calldata cid) external;
    function pauseMinting() external;
    function unpauseMinting() external;

    function standingOf(address account) external view returns (uint256);
    function totalStanding() external view returns (uint256);
    function getSession(uint256 id) external view returns (Session memory);
    function getSignOff(uint256 id) external view returns (SignOff memory);
    function nextCountedSessionAt() external view returns (uint256);
    function pausedUntil() external view returns (uint64);
    function nextPauseAt(address officer) external view returns (uint256);
    function unpauseApprover() external view returns (address);
}
