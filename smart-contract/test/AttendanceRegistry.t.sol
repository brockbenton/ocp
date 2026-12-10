// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC5805} from "@openzeppelin/contracts/interfaces/IERC5805.sol";

import {AttendanceRegistry} from "../src/AttendanceRegistry.sol";
import {IAttendanceRegistry} from "../src/interfaces/IAttendanceRegistry.sol";
import {ReferenceDecay} from "./helpers/ReferenceDecay.sol";
import {ClubBase} from "./helpers/ClubBase.sol";

contract AttendanceRegistryTest is ClubBase {
    // -------------------------------------------------------------------------
    // Construction and roles
    // -------------------------------------------------------------------------

    function test_constructor_rolesAndImmutables() public view {
        assertTrue(registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), address(timelock)));
        assertTrue(registry.hasRole(registry.ADMIN_ROLE(), officerA));
        assertTrue(registry.hasRole(registry.ADMIN_ROLE(), officerB));
        assertTrue(registry.hasRole(registry.RELAY_ROLE(), relay));
        assertEq(registry.getRoleMemberCount(registry.ADMIN_ROLE()), 2);
        assertEq(registry.TIMELOCK(), address(timelock));
        assertEq(registry.HALF_LIFE(), HALF_LIFE);
    }

    function test_constructor_rejectsBadInputs() public {
        address[] memory officers = new address[](2);
        officers[0] = officerA;
        officers[1] = officerB;
        vm.expectRevert(IAttendanceRegistry.ZeroAddress.selector);
        new AttendanceRegistry(address(0), officers, relay, "cid", HALF_LIFE);
        vm.expectRevert(IAttendanceRegistry.ZeroAddress.selector);
        new AttendanceRegistry(address(timelock), officers, address(0), "cid", HALF_LIFE);
        vm.expectRevert(IAttendanceRegistry.InvalidHalfLife.selector);
        new AttendanceRegistry(address(timelock), officers, relay, "cid", 30 days - 1);
        vm.expectRevert(IAttendanceRegistry.InvalidHalfLife.selector);
        new AttendanceRegistry(address(timelock), officers, relay, "cid", 3650 days + 1);

        // Two entries for the same wallet are one officer.
        officers[1] = officerA;
        vm.expectRevert(IAttendanceRegistry.OfficerFloor.selector);
        new AttendanceRegistry(address(timelock), officers, relay, "cid", HALF_LIFE);
        vm.expectRevert(IAttendanceRegistry.OfficerFloor.selector);
        new AttendanceRegistry(address(timelock), new address[](0), relay, "cid", HALF_LIFE);
    }

    function test_roles_timelockAdminIsLocked() public {
        bytes32 admin = registry.DEFAULT_ADMIN_ROLE();
        vm.startPrank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.AdminLocked.selector);
        registry.grantRole(admin, alice);
        vm.expectRevert(IAttendanceRegistry.AdminLocked.selector);
        registry.revokeRole(admin, address(timelock));
        vm.expectRevert(IAttendanceRegistry.AdminLocked.selector);
        registry.renounceRole(admin, address(timelock));
        vm.stopPrank();
    }

    function test_roles_officersChangeOnlyThroughTheTimelock() public {
        bytes32 role = registry.ADMIN_ROLE();
        bytes32 defaultAdmin = registry.DEFAULT_ADMIN_ROLE();
        vm.prank(officerA);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, officerA, defaultAdmin)
        );
        registry.grantRole(role, officerC);

        // Grant first, then revoke: the floor never blocks a swap.
        vm.startPrank(address(timelock));
        registry.grantRole(role, officerC);
        registry.revokeRole(role, officerA);
        vm.stopPrank();
        assertFalse(registry.hasRole(role, officerA));
        assertEq(registry.getRoleMemberCount(role), 2);
    }

    function test_officerFloor_blocksRevokeAndRenounce() public {
        bytes32 role = registry.ADMIN_ROLE();
        vm.prank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.OfficerFloor.selector);
        registry.revokeRole(role, officerA);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.OfficerFloor.selector);
        registry.renounceRole(role, officerA);
    }

    function test_officers_cannotBeTheTimelockOrZero() public {
        bytes32 role = registry.ADMIN_ROLE();
        vm.startPrank(address(timelock));
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.InvalidOfficer.selector, address(timelock)));
        registry.grantRole(role, address(timelock));
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.InvalidOfficer.selector, address(0)));
        registry.grantRole(role, address(0));
        vm.stopPrank();
    }

    // -------------------------------------------------------------------------
    // Sessions and minting
    // -------------------------------------------------------------------------

    function test_createSession_validatesAndStores() public {
        vm.prank(alice);
        vm.expectRevert();
        registry.createSession(1, 1, "n", "s", 10, "");

        vm.startPrank(officerA);
        vm.expectRevert(IAttendanceRegistry.InvalidDate.selector);
        registry.createSession(1, 0, "n", "s", 10, "");
        vm.expectRevert(IAttendanceRegistry.InvalidMaxAttendees.selector);
        registry.createSession(1, 1, "n", "s", 0, "");
        vm.expectRevert(IAttendanceRegistry.InvalidMaxAttendees.selector);
        registry.createSession(1, 1, "n", "s", 301, "");
        registry.createSession(1, 5, "Intro", "Fall 2026", 300, "cid1");
        vm.expectRevert(IAttendanceRegistry.SessionAlreadyExists.selector);
        registry.createSession(1, 5, "Intro", "Fall 2026", 300, "");
        vm.stopPrank();

        IAttendanceRegistry.Session memory session = registry.getSession(1);
        assertEq(session.name, "Intro");
        assertEq(session.maxAttendees, 300);
        assertEq(registry.uri(1), "ipfs://cid1");
    }

    function test_mint_onlyRelayAndOncePerAccount() public {
        _createSession(1, 10);
        vm.prank(officerA);
        vm.expectRevert();
        registry.mint(alice, 1);

        _mint(1, alice);
        assertEq(registry.balanceOf(alice, 1), 1);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.AlreadyCheckedIn.selector);
        registry.mint(alice, 1);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.InvalidRecipient.selector);
        registry.mint(address(0), 1);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.SessionDoesNotExist.selector);
        registry.mint(bob, 2);
    }

    function test_mint_stopsAtTheCap() public {
        _createSession(1, 2);
        _mint(1, alice);
        _mint(1, bob);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.SessionFull.selector);
        registry.mint(carol, 1);
        assertEq(registry.getSession(1).minted, 2);
    }

    function test_mintBatch_skipsBadEntriesWithoutReverting() public {
        _createSession(1, 2);
        _mint(1, alice);
        address[] memory batch = new address[](4);
        batch[0] = address(0);
        batch[1] = alice;
        batch[2] = bob;
        batch[3] = carol;

        vm.expectEmit(address(registry));
        emit IAttendanceRegistry.TokenMintSkipped(address(0), 1, IAttendanceRegistry.SkipReason.InvalidRecipient);
        vm.expectEmit(address(registry));
        emit IAttendanceRegistry.TokenMintSkipped(alice, 1, IAttendanceRegistry.SkipReason.AlreadyCheckedIn);
        vm.expectEmit(address(registry));
        emit IAttendanceRegistry.TokenMinted(bob, 1);
        vm.expectEmit(address(registry));
        emit IAttendanceRegistry.TokenMintSkipped(carol, 1, IAttendanceRegistry.SkipReason.SessionFull);
        vm.prank(relay);
        registry.mintBatch(batch, 1);

        assertEq(registry.getSession(1).minted, 2);
        assertEq(registry.balanceOf(bob, 1), 1);
        assertEq(registry.balanceOf(carol, 1), 0);
    }

    function test_mintBatch_boundsTheBatchSize() public {
        _createSession(1, 300);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.BatchTooLarge.selector);
        registry.mintBatch(_members(201), 1);
    }

    function test_mint_contractRecipientCannotBlockTheBatch() public {
        _createSession(1, 10);
        address rejecting = address(new Rejecting1155());
        address[] memory batch = new address[](2);
        batch[0] = rejecting;
        batch[1] = alice;
        vm.prank(relay);
        registry.mintBatch(batch, 1);
        assertEq(registry.balanceOf(rejecting, 1), 1);
        assertEq(registry.balanceOf(alice, 1), 1);
    }

    function test_tokens_areSoulbound() public {
        _createSession(1, 10);
        _mint(1, alice);
        vm.startPrank(alice);
        vm.expectRevert(IAttendanceRegistry.Soulbound.selector);
        registry.safeTransferFrom(alice, bob, 1, 1, "");
        vm.expectRevert(IAttendanceRegistry.Soulbound.selector);
        registry.setApprovalForAll(bob, true);
        vm.stopPrank();
    }

    // -------------------------------------------------------------------------
    // Two-officer sign-off
    // -------------------------------------------------------------------------

    function test_signOff_closeStopsMintingAndRecordsTheCount() public {
        _createSession(1, 10);
        _mint(1, alice);
        _mint(1, bob);
        _close(1);

        IAttendanceRegistry.SignOff memory signOff = registry.getSignOff(1);
        assertEq(signOff.closer, officerA);
        assertEq(signOff.count, 2);
        assertEq(uint8(signOff.status), uint8(IAttendanceRegistry.Status.Pending));

        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.SessionNotOpen.selector);
        registry.mint(carol, 1);
        vm.prank(relay);
        vm.expectRevert(IAttendanceRegistry.SessionNotOpen.selector);
        registry.mintBatch(_list(carol), 1);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.SessionNotOpen.selector);
        registry.closeSession(1);
    }

    function test_signOff_closeNeedsAnOfficerAndARealSession() public {
        _createSession(1, 10);
        vm.prank(relay);
        vm.expectRevert();
        registry.closeSession(1);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.SessionDoesNotExist.selector);
        registry.closeSession(99);
    }

    function test_signOff_theClosingOfficerCannotConfirm() public {
        _createSession(1, 10);
        _mint(1, alice);
        _close(1);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.SameOfficer.selector);
        registry.confirmSession(1);
    }

    function test_signOff_onlyOfficersOrTheTimelockConfirm() public {
        _createSession(1, 10);
        _close(1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.NotOfficerOrTimelock.selector, alice));
        registry.confirmSession(1);
        vm.prank(relay);
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.NotOfficerOrTimelock.selector, relay));
        registry.confirmSession(1);

        vm.prank(address(timelock));
        registry.confirmSession(1);
        assertEq(uint8(registry.getSignOff(1).status), uint8(IAttendanceRegistry.Status.Confirmed));
    }

    function test_signOff_confirmOnlyWhenPending() public {
        _createSession(1, 10);
        vm.prank(officerB);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.confirmSession(1);
        _close(1);
        _confirm(1);
        vm.prank(officerB);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.confirmSession(1);
        vm.prank(officerB);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.rejectSession(1);
    }

    function test_signOff_anyOfficerCanReject_andItNeverCounts() public {
        _createSession(1, 10);
        _mint(1, alice);
        _close(1);
        vm.prank(officerA);
        registry.rejectSession(1);
        assertEq(uint8(registry.getSignOff(1).status), uint8(IAttendanceRegistry.Status.Rejected));
        assertEq(registry.balanceOf(alice, 1), 1);
        assertEq(registry.standingOf(alice), 0);
        assertEq(registry.totalStanding(), 0);

        vm.prank(officerB);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.confirmSession(1);
    }

    function test_signOff_emptySessionConfirmsWithNoStanding() public {
        _createSession(1, 10);
        _close(1);
        _confirm(1);
        assertEq(registry.totalStanding(), 0);
    }

    // -------------------------------------------------------------------------
    // Standing
    // -------------------------------------------------------------------------

    function test_standing_isZeroUntilConfirmed() public {
        _createSession(1, 10);
        _mint(1, alice);
        assertEq(registry.standingOf(alice), 0);
        _close(1);
        assertEq(registry.standingOf(alice), 0);
        _confirm(1);
        assertEq(registry.standingOf(alice), STANDING);
        assertEq(registry.totalStanding(), STANDING);
    }

    function test_standing_halvesEveryHalfLife() public {
        _countedMeeting(1, _list(alice));
        skip(HALF_LIFE);
        assertEq(registry.standingOf(alice), STANDING / 2);
        skip(HALF_LIFE);
        assertEq(registry.standingOf(alice), STANDING / 4);
        assertEq(registry.totalStanding(), STANDING / 4);
    }

    function test_standing_decaysFromConfirmationNotFromMinting() public {
        _createSession(1, 10);
        _mint(1, alice);
        skip(HALF_LIFE);
        _close(1);
        _confirm(1);
        assertEq(registry.standingOf(alice), STANDING);
    }

    function test_standing_attendancesStackAndEachDecaysOnItsOwn() public {
        _countedMeeting(1, _list(alice));
        skip(HALF_LIFE);
        _countedMeeting(2, _list(alice));
        assertEq(registry.standingOf(alice), STANDING + STANDING / 2);
        skip(HALF_LIFE);
        assertEq(registry.standingOf(alice), STANDING / 2 + STANDING / 4);
    }

    function test_standing_matchesTheReferenceModel() public {
        _countedMeeting(1, _list(alice));
        uint256 first = block.timestamp;
        skip(37 days);
        _countedMeeting(2, _list(alice));
        uint256 second = block.timestamp;
        skip(101 days + 5 hours);
        uint256 expected = ReferenceDecay.decay(STANDING, block.timestamp - first, HALF_LIFE)
            + ReferenceDecay.decay(STANDING, block.timestamp - second, HALF_LIFE);
        assertApproxEqAbs(registry.standingOf(alice), expected, 4);
    }

    function test_standing_onlyAttendeesHaveIt() public {
        _meeting(1, _list(alice));
        assertEq(registry.standingOf(bob), 0);
        assertEq(registry.getVotes(bob), 0);
    }

    function test_standing_totalIsTheSumOfEveryMember() public {
        address[] memory two = new address[](2);
        two[0] = alice;
        two[1] = bob;
        _meeting(1, two);
        skip(23 days);
        _meeting(2, _list(alice));
        skip(61 days);
        assertEq(registry.totalStanding(), registry.standingOf(alice) + registry.standingOf(bob));
    }

    function test_standing_longInactivityDecaysToZero() public {
        _meeting(1, _list(alice));
        skip(128 * HALF_LIFE);
        assertEq(registry.standingOf(alice), 0);
        assertEq(registry.totalStanding(), 0);
    }

    // -------------------------------------------------------------------------
    // IVotes
    // -------------------------------------------------------------------------

    function test_votes_clockIsTimestamp() public view {
        assertEq(registry.clock(), uint48(block.timestamp));
        assertEq(registry.CLOCK_MODE(), "mode=timestamp");
    }

    function test_votes_pastLookupsRejectTheFuture() public {
        uint256 now_ = block.timestamp;
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.FutureLookup.selector, now_, uint48(now_)));
        registry.getPastVotes(alice, now_);
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.FutureLookup.selector, now_ + 1, uint48(now_)));
        registry.getPastTotalSupply(now_ + 1);
    }

    function test_votes_snapshotsNeverChange() public {
        _meeting(1, _list(alice));
        skip(1 days);
        uint256 snapshot = block.timestamp - 1;
        skip(1);
        uint256 votes = registry.getPastVotes(alice, snapshot);
        uint256 supply = registry.getPastTotalSupply(snapshot);
        assertGt(votes, 0);

        // Later meetings, rejections and decay cannot reach back.
        _meeting(2, _list(alice));
        _createSession(3, 10);
        _mint(3, bob);
        _close(3);
        vm.prank(officerB);
        registry.rejectSession(3);
        skip(HALF_LIFE);
        assertEq(registry.getPastVotes(alice, snapshot), votes);
        assertEq(registry.getPastTotalSupply(snapshot), supply);
    }

    function test_votes_pastValueDoesNotCountLaterConfirmations() public {
        skip(1 days);
        uint256 before_ = block.timestamp;
        skip(1 days);
        _meeting(1, _list(alice));
        skip(1 days);
        uint256 after_ = block.timestamp;
        uint256 standing = registry.standingOf(alice);
        skip(1);
        assertEq(registry.getPastVotes(alice, before_), 0);
        assertEq(registry.getPastTotalSupply(before_), 0);
        assertEq(registry.getPastVotes(alice, after_), standing);
        assertEq(registry.getPastTotalSupply(after_), standing);
    }

    function test_votes_delegationIsDisabled() public {
        assertEq(registry.delegates(alice), alice);
        vm.expectRevert(IAttendanceRegistry.DelegationDisabled.selector);
        registry.delegate(bob);
        vm.expectRevert(IAttendanceRegistry.DelegationDisabled.selector);
        registry.delegateBySig(bob, 0, 0, 0, bytes32(0), bytes32(0));
    }

    function test_votes_supportsTheGovernorTokenInterface() public view {
        assertEq(IERC5805(address(registry)).CLOCK_MODE(), "mode=timestamp");
    }

    function testFuzz_standing_totalMatchesMembers(uint8 meetings, uint32 gap, uint8 attendeeMask) public {
        meetings = uint8(bound(meetings, 1, 12));
        gap = uint32(bound(gap, 1 hours, 120 days));
        address[3] memory who = [alice, bob, carol];
        for (uint256 i = 0; i < meetings; ++i) {
            address[] memory attendees = new address[](0);
            for (uint256 j = 0; j < 3; ++j) {
                if ((attendeeMask >> j) & 1 == 1 || (i + j) % 2 == 0) {
                    attendees = _append(attendees, who[j]);
                }
            }
            _meeting(i + 1, attendees);
            skip(gap);
        }
        assertEq(
            registry.totalStanding(), registry.standingOf(alice) + registry.standingOf(bob) + registry.standingOf(carol)
        );
    }

    // -------------------------------------------------------------------------
    // Pause
    // -------------------------------------------------------------------------

    function test_pause_blocksMintingForFourteenDays() public {
        _createSession(1, 10);
        vm.prank(officerA);
        registry.pauseMinting();
        vm.prank(relay);
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.MintingIsPaused.selector, START + 14 days));
        registry.mint(alice, 1);
        skip(14 days);
        _mint(1, alice);
    }

    function test_pause_doesNotBlockSignOff() public {
        _createSession(1, 10);
        _mint(1, alice);
        vm.prank(officerA);
        registry.pauseMinting();
        _close(1);
        _confirm(1);
        assertEq(registry.standingOf(alice), STANDING);
    }

    function test_pause_eachOfficerOncePerThirtyDays() public {
        vm.prank(officerA);
        registry.pauseMinting();
        skip(14 days);
        vm.prank(officerA);
        vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.PauseCooldown.selector, START + 30 days));
        registry.pauseMinting();
        skip(16 days);
        vm.prank(officerA);
        registry.pauseMinting();
    }

    function test_pause_needsTwoOfficersOrTheTimelockToUnpause() public {
        vm.prank(officerA);
        registry.pauseMinting();

        vm.prank(officerA);
        registry.unpauseMinting();
        assertGt(registry.pausedUntil(), block.timestamp);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.AlreadyApproved.selector);
        registry.unpauseMinting();
        vm.prank(officerB);
        registry.unpauseMinting();
        assertEq(registry.pausedUntil(), 0);

        vm.prank(officerB);
        registry.pauseMinting();
        vm.prank(address(timelock));
        registry.unpauseMinting();
        assertEq(registry.pausedUntil(), 0);
    }

    function test_pause_unpauseWhenNotPausedReverts() public {
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.MintingNotPaused.selector);
        registry.unpauseMinting();
    }

    // -------------------------------------------------------------------------
    // Metadata
    // -------------------------------------------------------------------------

    function test_metadata_officersSetIt() public {
        assertEq(registry.uri(7), "ipfs://base-cid/7.json");
        vm.prank(officerA);
        registry.setBaseCid("new-base");
        assertEq(registry.uri(7), "ipfs://new-base/7.json");

        vm.prank(alice);
        vm.expectRevert();
        registry.setBaseCid("x");
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.SessionDoesNotExist.selector);
        registry.setSessionMetadata(7, "cid");

        _createSession(7, 10);
        vm.prank(officerA);
        registry.setSessionMetadata(7, "session-cid");
        assertEq(registry.uri(7), "ipfs://session-cid");
    }

    // -------------------------------------------------------------------------
    // Session window: one Standing-earning session per 12 hours
    // -------------------------------------------------------------------------

    event SessionNotCounted(uint256 indexed sessionId, uint48 windowEndsAt);
    event SessionVoided(uint256 indexed sessionId, address indexed caller, uint48 voidedAt);

    function test_window_secondSessionInsideTheWindowCountsForNothing() public {
        _countedMeeting(1, _list(alice));
        uint256 first = block.timestamp;
        assertEq(registry.nextCountedSessionAt(), first + 12 hours);
        skip(12 hours - 1);

        _createSession(2, 10);
        _mint(2, alice);
        _mint(2, bob);
        _close(2);
        vm.expectEmit(true, false, false, true, address(registry));
        emit SessionNotCounted(2, uint48(first + 12 hours));
        _confirm(2);

        // Still Confirmed, with its count recorded, but worth nothing.
        assertEq(uint8(registry.getSignOff(2).status), uint8(IAttendanceRegistry.Status.Confirmed));
        assertEq(registry.getSignOff(2).count, 2);
        assertEq(registry.standingOf(bob), 0);
        assertEq(registry.standingOf(alice), registry.totalStanding());
        assertEq(registry.nextCountedSessionAt(), first + 12 hours);
    }

    function test_window_countsAgainExactlyAtTwelveHours() public {
        _countedMeeting(1, _list(alice));
        uint256 first = block.timestamp;
        skip(12 hours);
        _countedMeeting(2, _list(bob));
        assertGt(registry.standingOf(bob), 0);
        assertEq(registry.nextCountedSessionAt(), first + 24 hours);
    }

    function test_window_anchorsOnTheLastCountedSessionNotTheLastConfirmed() public {
        _countedMeeting(1, _list(alice)); // counted at T
        skip(8 hours);
        _countedMeeting(2, _list(bob)); // T+8h: dropped, must not move the window
        skip(4 hours);
        _countedMeeting(3, _list(carol)); // T+12h: counts
        assertEq(registry.standingOf(bob), 0);
        assertGt(registry.standingOf(carol), 0);
    }

    function test_window_emptySessionNeverUsesTheWindow() public {
        _countedMeeting(1, new address[](0));
        assertEq(registry.nextCountedSessionAt(), 0);
        _countedMeeting(2, _list(alice));
        assertGt(registry.standingOf(alice), 0);
    }

    function test_window_rejectedSessionNeverUsesTheWindow() public {
        _createSession(1, 10);
        _mint(1, alice);
        _close(1);
        vm.prank(officerB);
        registry.rejectSession(1);
        assertEq(registry.nextCountedSessionAt(), 0);
        _countedMeeting(2, _list(bob));
        assertGt(registry.standingOf(bob), 0);
    }

    function test_window_timelockConfirmationIsSubjectToIt() public {
        _countedMeeting(1, _list(alice));
        _createSession(2, 10);
        _mint(2, bob);
        _close(2);
        vm.prank(address(timelock));
        registry.confirmSession(2);
        assertEq(registry.standingOf(bob), 0);
    }

    function test_window_uncountedSessionCannotBeVoided() public {
        _countedMeeting(1, _list(alice));
        _countedMeeting(2, _list(bob)); // dropped
        vm.prank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.NothingToVoid.selector);
        registry.voidSession(2);
    }

    // -------------------------------------------------------------------------
    // voidSession (Timelock only, forward-looking)
    // -------------------------------------------------------------------------

    function test_void_stopsTheSessionCountingFromNowOn() public {
        _countedMeeting(1, _list(alice));
        _meeting_afterWindow(2, _list(alice));
        uint256 both = registry.standingOf(alice);
        assertEq(both, registry.totalStanding());

        vm.expectEmit(true, true, false, true, address(registry));
        emit SessionVoided(1, address(timelock), uint48(block.timestamp));
        vm.prank(address(timelock));
        registry.voidSession(1);

        assertEq(uint8(registry.getSignOff(1).status), uint8(IAttendanceRegistry.Status.Voided));
        assertLt(registry.standingOf(alice), both);
        assertEq(registry.standingOf(alice), registry.totalStanding());
        // The tokens remain; only the Standing is gone.
        assertEq(registry.balanceOf(alice, 1), 1);
    }

    function test_void_onlyTheTimelock() public {
        _countedMeeting(1, _list(alice));
        address[4] memory callers = [officerA, officerB, relay, alice];
        for (uint256 i = 0; i < callers.length; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(abi.encodeWithSelector(IAttendanceRegistry.NotTimelock.selector, callers[i]));
            registry.voidSession(1);
        }
        assertGt(registry.standingOf(alice), 0);
    }

    function test_void_onlyConfirmedSessions() public {
        vm.startPrank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.NotConfirmed.selector);
        registry.voidSession(99); // unknown
        vm.stopPrank();

        _createSession(1, 10);
        _mint(1, alice);
        vm.prank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.NotConfirmed.selector);
        registry.voidSession(1); // Open

        _close(1);
        vm.prank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.NotConfirmed.selector);
        registry.voidSession(1); // Pending

        vm.prank(officerB);
        registry.rejectSession(1);
        vm.prank(address(timelock));
        vm.expectRevert(IAttendanceRegistry.NotConfirmed.selector);
        registry.voidSession(1); // Rejected
    }

    function test_void_cannotBeRepeated() public {
        _countedMeeting(1, _list(alice));
        vm.startPrank(address(timelock));
        registry.voidSession(1);
        vm.expectRevert(IAttendanceRegistry.NotConfirmed.selector);
        registry.voidSession(1);
        vm.stopPrank();
    }

    function test_void_aVoidedSessionCannotBeConfirmedOrRejectedAgain() public {
        _countedMeeting(1, _list(alice));
        vm.prank(address(timelock));
        registry.voidSession(1);
        vm.prank(officerA);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.rejectSession(1);
        vm.prank(officerB);
        vm.expectRevert(IAttendanceRegistry.NotPending.selector);
        registry.confirmSession(1);
    }

    function test_void_theWindowStaysUsed() public {
        _countedMeeting(1, _list(alice));
        vm.prank(address(timelock));
        registry.voidSession(1);
        _countedMeeting(2, _list(bob)); // same window: still dropped
        assertEq(registry.standingOf(bob), 0);
    }

    function test_void_pastSnapshotsKeepTheSession() public {
        _countedMeeting(1, _list(alice));
        skip(1 days);
        uint256 snapshot = block.timestamp;
        skip(1 days);
        uint256 votes = registry.getPastVotes(alice, snapshot);
        uint256 supply = registry.getPastTotalSupply(snapshot);
        assertGt(votes, 0);
        assertEq(supply, votes);

        vm.prank(address(timelock));
        registry.voidSession(1);
        uint256 voidedAt = block.timestamp;
        skip(1);

        // Before the void: unchanged. At and after it: gone.
        assertEq(registry.getPastVotes(alice, snapshot), votes);
        assertEq(registry.getPastTotalSupply(snapshot), supply);
        assertGt(registry.getPastVotes(alice, voidedAt - 1), 0);
        assertEq(registry.getPastVotes(alice, voidedAt), 0);
        assertEq(registry.getPastTotalSupply(voidedAt), 0);
        assertEq(registry.getVotes(alice), 0);
        skip(HALF_LIFE);
        assertEq(registry.getPastVotes(alice, snapshot), votes);
    }

    function test_void_aLaterSessionStillCountsAndEarlierSnapshotsIgnoreIt() public {
        _countedMeeting(1, _list(alice));
        skip(1 days);
        vm.prank(address(timelock));
        registry.voidSession(1);
        uint256 voidedAt = block.timestamp;
        skip(12 hours);
        _countedMeeting(2, _list(alice));
        skip(1);
        assertEq(registry.getPastVotes(alice, voidedAt), 0);
        assertGt(registry.standingOf(alice), 0);
        assertEq(registry.standingOf(alice), registry.totalStanding());
    }

    function test_void_proposalSnapshotsStayFixed() public {
        // A vote's weight is read at its snapshot, so voiding later cannot change it.
        _countedMeeting(1, _list(alice));
        skip(1 hours);
        uint256 snapshot = block.timestamp;
        skip(1);
        uint256 weight = registry.getPastVotes(alice, snapshot);
        vm.prank(address(timelock));
        registry.voidSession(1);
        skip(1);
        assertEq(registry.getPastVotes(alice, snapshot), weight);
    }

    /// @dev A meeting held after the window of the previous one.
    function _meeting_afterWindow(uint256 id, address[] memory attendees) private {
        skip(SESSION_WINDOW);
        _countedMeeting(id, attendees);
    }

    /// @dev Random meetings, voids and waits: the total always equals the sum of the members,
    ///      and every earlier snapshot reads the same at the end.
    function testFuzz_standing_totalMatchesMembersWithWindowAndVoids(uint256 seed) public {
        address[4] memory who = [alice, bob, carol, makeAddr("dave")];
        uint256[] memory snapTimes = new uint256[](24);
        uint256[] memory snapTotals = new uint256[](24);
        uint256[][] memory snapVotes = new uint256[][](24);
        uint256 snaps;
        uint256 sessions;

        for (uint256 step = 0; step < 24; ++step) {
            seed = uint256(keccak256(abi.encode(seed, step)));
            uint256 action = seed % 4;
            uint256 r = seed >> 8;
            if (action <= 1) {
                address[] memory attendees = new address[](0);
                for (uint256 j = 0; j < 4; ++j) {
                    if ((r >> j) & 1 == 1) attendees = _append(attendees, who[j]);
                }
                _countedMeeting(++sessions, attendees);
            } else if (action == 2 && sessions != 0) {
                vm.prank(address(timelock));
                try registry.voidSession(1 + (r % sessions)) {} catch {}
            } else {
                skip(1 + (r % 20 hours));
            }
            skip(1);

            uint256 sum;
            snapVotes[snaps] = new uint256[](4);
            for (uint256 j = 0; j < 4; ++j) {
                sum += registry.standingOf(who[j]);
            }
            assertEq(registry.totalStanding(), sum);

            skip(1);
            snapTimes[snaps] = block.timestamp - 1;
            snapTotals[snaps] = registry.getPastTotalSupply(snapTimes[snaps]);
            for (uint256 j = 0; j < 4; ++j) {
                snapVotes[snaps][j] = registry.getPastVotes(who[j], snapTimes[snaps]);
            }
            ++snaps;
        }

        skip(HALF_LIFE / 3);
        for (uint256 i = 0; i < snaps; ++i) {
            assertEq(registry.getPastTotalSupply(snapTimes[i]), snapTotals[i]);
            uint256 sum;
            for (uint256 j = 0; j < 4; ++j) {
                assertEq(registry.getPastVotes(who[j], snapTimes[i]), snapVotes[i][j]);
                sum += snapVotes[i][j];
            }
            assertEq(snapTotals[i], sum);
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    function _append(address[] memory list, address item) private pure returns (address[] memory out) {
        out = new address[](list.length + 1);
        for (uint256 i = 0; i < list.length; ++i) {
            out[i] = list[i];
        }
        out[list.length] = item;
    }
}

/// @dev A recipient that would revert if the registry called its ERC-1155 receiver hook.
contract Rejecting1155 {
    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert("no");
    }
}
