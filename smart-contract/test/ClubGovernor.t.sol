// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {IERC5805} from "@openzeppelin/contracts/interfaces/IERC5805.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

import {GovernorSettings} from "@openzeppelin/contracts/governance/extensions/GovernorSettings.sol";

import {ClubGovernor} from "../src/ClubGovernor.sol";
import {IAttendanceRegistry} from "../src/interfaces/IAttendanceRegistry.sol";
import {GovernanceBase} from "./helpers/GovernanceBase.sol";

contract ClubGovernorTest is GovernanceBase {
    address[] private s_members;

    /// @dev alice, bob and carol each attend four meetings: 40 Standing apiece, 120 in total.
    function setUp() public override {
        super.setUp();
        s_members = [alice, bob, carol];
        for (uint256 i = 1; i <= 4; ++i) {
            _meeting(i, s_members);
        }
        skip(1 hours);
    }

    function _voters2() private view returns (address[] memory voters) {
        voters = new address[](2);
        voters[0] = alice;
        voters[1] = bob;
    }

    function _setVotingPeriod(uint32 period) private view returns (Proposal memory) {
        return _action(address(governor), abi.encodeCall(GovernorSettings.setVotingPeriod, (period)), "period");
    }

    // -------------------------------------------------------------------------
    // Configuration
    // -------------------------------------------------------------------------

    function test_defaults() public view {
        assertEq(governor.votingDelay(), 1 hours);
        assertEq(governor.votingPeriod(), 3 days);
        assertEq(governor.proposalThreshold(), 25e18);
        assertEq(governor.quorumNumerator(), 10);
        assertEq(governor.MIN_QUORUM(), 100e18);
        assertEq(timelock.getMinDelay(), 1 days);
        assertEq(address(governor.token()), address(registry));
        assertEq(address(governor.timelock()), address(timelock));
    }

    function test_constructor_rejectsAnEmptyQuorumFloor() public {
        ClubGovernor.Settings memory settings = _defaultSettings();
        settings.minQuorum = 0;
        vm.expectRevert(ClubGovernor.InvalidMinQuorum.selector);
        new ClubGovernor(registry, timelock, settings);
    }

    function test_constructor_enforcesBounds() public {
        ClubGovernor.Settings memory settings = _defaultSettings();
        settings.votingDelay = 1 hours - 1;
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingDelayOutOfBounds.selector, 1 hours - 1));
        new ClubGovernor(registry, timelock, settings);

        settings = _defaultSettings();
        settings.votingPeriod = 3 days - 1;
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingPeriodOutOfBounds.selector, 3 days - 1));
        new ClubGovernor(registry, timelock, settings);

        settings = _defaultSettings();
        settings.proposalThreshold = 9e18;
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.ProposalThresholdOutOfBounds.selector, 9e18));
        new ClubGovernor(registry, timelock, settings);

        settings = _defaultSettings();
        settings.quorumNumerator = 31;
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.QuorumNumeratorOutOfBounds.selector, 31));
        new ClubGovernor(registry, timelock, settings);
    }

    function test_setters_onlyThroughGovernance() public {
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, address(this)));
        governor.setVotingPeriod(5 days);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, address(this)));
        governor.setVotingDelay(2 hours);
    }

    /// @dev The setters are internal and run only inside an executed proposal, so a harness
    ///      reaches them directly.
    function test_setters_eachBoundRejectsBothSides() public {
        GovernorHarness h = new GovernorHarness(registry, timelock, _defaultSettings());
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingDelayOutOfBounds.selector, 1 hours - 1));
        h.setDelay(1 hours - 1);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingDelayOutOfBounds.selector, 7 days + 1));
        h.setDelay(7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingPeriodOutOfBounds.selector, 3 days - 1));
        h.setPeriod(3 days - 1);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.VotingPeriodOutOfBounds.selector, 14 days + 1));
        h.setPeriod(14 days + 1);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.ProposalThresholdOutOfBounds.selector, 9e18));
        h.setThreshold(9e18);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.ProposalThresholdOutOfBounds.selector, 1_000e18 + 1));
        h.setThreshold(1_000e18 + 1);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.QuorumNumeratorOutOfBounds.selector, 4));
        h.setQuorum(4);
        vm.expectRevert(abi.encodeWithSelector(ClubGovernor.QuorumNumeratorOutOfBounds.selector, 31));
        h.setQuorum(31);

        h.setDelay(7 days);
        h.setPeriod(14 days);
        h.setThreshold(1_000e18);
        h.setQuorum(30);
        assertEq(h.votingPeriod(), 14 days);
    }

    function test_updateTimelock_isDisabled() public {
        vm.prank(address(timelock));
        vm.expectRevert(ClubGovernor.TimelockIsFixed.selector);
        governor.updateTimelock(timelock);
    }

    // -------------------------------------------------------------------------
    // Proposing
    // -------------------------------------------------------------------------

    function test_propose_needsTheThreshold() public {
        address nobody = makeAddr("nobody");
        Proposal memory p = _setVotingPeriod(5 days);
        vm.prank(nobody);
        vm.expectRevert();
        governor.propose(p.targets, p.values, p.calldatas, p.description);
        _propose(p, alice);
        assertEq(uint8(_state(p.id)), uint8(IGovernor.ProposalState.Pending));
    }

    function test_propose_threeAttendancesQualify() public {
        address newcomer = makeAddr("newcomer");
        for (uint256 i = 0; i < 3; ++i) {
            _meeting(200 + i, _list(newcomer));
        }
        skip(1);
        assertGe(registry.getPastVotes(newcomer, block.timestamp - 1), 25e18);
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, newcomer);

        // Two are not enough.
        address twice = makeAddr("twice");
        _meeting(210, _list(twice));
        _meeting(211, _list(twice));
        skip(1);
        Proposal memory q = _setVotingPeriod(6 days);
        vm.prank(twice);
        vm.expectRevert();
        governor.propose(q.targets, q.values, q.calldatas, q.description);
    }

    function test_void_governanceCanVoidASessionAndSnapshotsHold() public {
        uint256 snapshot = block.timestamp - 1;
        uint256 before_ = registry.getPastVotes(alice, snapshot);
        uint256 supplyBefore = registry.getPastTotalSupply(snapshot);
        assertGt(before_, 0);

        Proposal memory p = _action(address(registry), abi.encodeCall(registry.voidSession, (4)), "void session 4");
        _propose(p, alice);
        _toVoting();
        _vote(p.id, alice, FOR);
        _vote(p.id, bob, FOR);
        _vote(p.id, carol, FOR);
        _endVoting();
        _queue(p);
        skip(timelock.getMinDelay());
        uint256 standingBefore = registry.standingOf(alice);
        _execute(p);

        assertEq(uint8(registry.getSignOff(4).status), uint8(IAttendanceRegistry.Status.Voided));
        assertLt(registry.standingOf(alice), standingBefore);
        assertEq(registry.getPastVotes(alice, snapshot), before_);
        assertEq(registry.getPastTotalSupply(snapshot), supplyBefore);
    }

    function test_propose_thresholdUsesDecayedStanding() public {
        // 40 Standing is above 25 now and below it after one half-life.
        skip(HALF_LIFE);
        Proposal memory p = _setVotingPeriod(5 days);
        vm.prank(alice);
        vm.expectRevert();
        governor.propose(p.targets, p.values, p.calldatas, p.description);

        // Two fresh meetings restore it.
        _meeting(5, s_members);
        _meeting(6, s_members);
        skip(1);
        _propose(p, alice);
    }

    // -------------------------------------------------------------------------
    // Quorum
    // -------------------------------------------------------------------------

    function _quorumWith(uint256 attendees) private returns (uint256) {
        _meeting(100 + attendees, _members(attendees));
        skip(1);
        return governor.quorum(block.timestamp - 1);
    }

    /// @dev The members from `setUp` add 120 Standing to each of these, so check the formula
    ///      against the registry's own total instead of fixed numbers.
    function test_quorum_followsTheFormula() public {
        for (uint256 n = 1; n <= 40; n += 13) {
            _quorumWith(n);
            uint256 supply = registry.getPastTotalSupply(block.timestamp - 1);
            uint256 fraction = supply / 10;
            uint256 floor = supply / 2 < 100e18 ? supply / 2 : 100e18;
            assertEq(governor.quorum(block.timestamp - 1), fraction > floor ? fraction : floor);
        }
    }

    function test_quorum_isNeverAboveHalfTheSupply() public {
        _quorumWith(2);
        uint256 supply = registry.getPastTotalSupply(block.timestamp - 1);
        assertLe(governor.quorum(block.timestamp - 1), supply / 2);
    }

    function test_quorum_zeroSupplyIsZero() public {
        skip(1);
        assertEq(governor.quorum(START - 1), 0);
    }

    // -------------------------------------------------------------------------
    // Voting
    // -------------------------------------------------------------------------

    function test_vote_weightIsStandingAtTheSnapshot() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        _vote(p.id, alice, FOR);
        (, uint256 forVotes,) = governor.proposalVotes(p.id);
        assertEq(forVotes, registry.getPastVotes(alice, governor.proposalSnapshot(p.id)));
        // Meetings are 12 hours apart, so the first has decayed a little.
        assertApproxEqAbs(forVotes, 40e18, 0.5e18);
    }

    function test_vote_laterStandingDoesNotCount() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();

        // A newcomer who attends after the snapshot has no vote.
        address late = makeAddr("late");
        _meeting(50, _list(late));
        skip(1);
        vm.prank(late);
        governor.castVote(p.id, FOR);
        (, uint256 forVotes,) = governor.proposalVotes(p.id);
        assertEq(forVotes, 0);
    }

    function test_vote_cannotVoteTwice() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        _vote(p.id, alice, FOR);
        vm.prank(alice);
        vm.expectRevert();
        governor.castVote(p.id, FOR);
    }

    function test_vote_noVotesIsDefeated() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        _endVoting();
        assertEq(uint8(_state(p.id)), uint8(IGovernor.ProposalState.Defeated));
    }

    function test_vote_belowQuorumIsDefeated() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        // Quorum is 60 of 120, and 40 is not enough.
        _vote(p.id, alice, FOR);
        _endVoting();
        assertEq(uint8(_state(p.id)), uint8(IGovernor.ProposalState.Defeated));
    }

    // -------------------------------------------------------------------------
    // The whole path
    // -------------------------------------------------------------------------

    function test_proposal_changesAParameter() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _pass(p, alice, _voters2());
        assertEq(governor.votingPeriod(), 5 days);
    }

    function test_proposal_executionWaitsForTheTimelock() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        _vote(p.id, alice, FOR);
        _vote(p.id, bob, FOR);
        _endVoting();
        _queue(p);
        vm.expectRevert();
        _execute(p);
        skip(1 days - 1);
        vm.expectRevert();
        _execute(p);
        skip(1);
        _execute(p);
        assertEq(governor.votingPeriod(), 5 days);
    }

    function test_proposal_wholeDecisionTakesUnderFiveDays() public {
        Proposal memory p = _setVotingPeriod(5 days);
        uint256 started = block.timestamp;
        _pass(p, alice, _voters2());
        assertLt(block.timestamp - started, 5 days + 1);
    }

    function test_officerElection_grantsThenRevokes() public {
        Proposal memory p;
        p.targets = new address[](2);
        p.values = new uint256[](2);
        p.calldatas = new bytes[](2);
        p.targets[0] = address(registry);
        p.targets[1] = address(registry);
        bytes32 role = registry.ADMIN_ROLE();
        p.calldatas[0] = abi.encodeCall(IAccessControl.grantRole, (role, officerC));
        p.calldatas[1] = abi.encodeCall(IAccessControl.revokeRole, (role, officerA));
        p.description = "Elect C, retire A";

        _pass(p, alice, _voters2());
        assertTrue(registry.hasRole(role, officerC));
        assertFalse(registry.hasRole(role, officerA));
        assertEq(registry.getRoleMemberCount(role), 2);
    }

    function test_guardian_canVetoOnlyWhileQueued() public {
        Proposal memory p = _setVotingPeriod(5 days);
        _propose(p, alice);
        _toVoting();
        _vote(p.id, alice, FOR);
        _vote(p.id, bob, FOR);
        _endVoting();
        _queue(p);

        bytes32 operation = _timelockId(p);
        vm.prank(guardian);
        timelock.cancel(operation);
        skip(1 days);
        vm.expectRevert();
        _execute(p);
    }

    function test_timelock_onlyTheGovernorProposes() public {
        vm.prank(guardian);
        vm.expectRevert();
        timelock.schedule(address(registry), 0, "", 0, 0, 1 days);
        bytes32 proposer = timelock.PROPOSER_ROLE();
        vm.prank(officerA);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, officerA, proposer)
        );
        timelock.schedule(address(registry), 0, "", 0, 0, 1 days);
    }
}

contract GovernorHarness is ClubGovernor {
    constructor(IERC5805 standing, TimelockController timelock_, Settings memory settings)
        ClubGovernor(standing, timelock_, settings)
    {}

    function setDelay(uint48 v) external {
        _setVotingDelay(v);
    }

    function setPeriod(uint32 v) external {
        _setVotingPeriod(v);
    }

    function setThreshold(uint256 v) external {
        _setProposalThreshold(v);
    }

    function setQuorum(uint256 v) external {
        _updateQuorumNumerator(v);
    }
}
