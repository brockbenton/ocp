// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

import {AttendanceRegistry} from "../../src/AttendanceRegistry.sol";
import {ClubGovernor} from "../../src/ClubGovernor.sol";
import {ClubTimelock} from "../../src/ClubTimelock.sol";
import {ClubDeployment} from "../../script/ClubDeployment.sol";

/// @dev A club bootstrapped the way the script does it. The test contract is the deployer.
abstract contract ClubBase is Test, ClubDeployment {
    uint256 internal constant HALF_LIFE = 180 days;
    uint256 internal constant STANDING = 10e18;
    uint256 internal constant SESSION_WINDOW = 12 hours;
    uint256 internal constant START = 1_800_000_000;

    AttendanceRegistry internal registry;
    ClubGovernor internal governor;
    ClubTimelock internal timelock;
    Club internal club;

    address internal officerA = makeAddr("officerA");
    address internal officerB = makeAddr("officerB");
    address internal officerC = makeAddr("officerC");
    address internal relay = makeAddr("relay");
    address internal guardian = makeAddr("guardianSafe");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    function setUp() public virtual {
        vm.warp(START);
        club = _deployClub(_config(), address(this));
        registry = club.registry;
        governor = club.governor;
        timelock = club.timelock;
    }

    function _config() internal view returns (Config memory) {
        address[] memory officers = new address[](2);
        officers[0] = officerA;
        officers[1] = officerB;
        return Config({
            relay: relay,
            guardian: guardian,
            officers: officers,
            baseCid: "base-cid",
            halfLife: HALF_LIFE,
            timelockDelay: 1 days,
            guardianTerm: 120 days,
            governor: _defaultSettings()
        });
    }

    // -------------------------------------------------------------------------
    // Meetings
    // -------------------------------------------------------------------------

    function _createSession(uint256 id, uint16 maxAttendees) internal {
        vm.prank(officerA);
        registry.createSession(id, uint64(block.timestamp), "Meeting", "Fall 2026", maxAttendees, "");
    }

    function _mint(uint256 id, address account) internal {
        vm.prank(relay);
        registry.mint(account, id);
    }

    function _mintAll(uint256 id, address[] memory accounts) internal {
        for (uint256 start = 0; start < accounts.length; start += 200) {
            uint256 end = start + 200 < accounts.length ? start + 200 : accounts.length;
            vm.prank(relay);
            registry.mintBatch(_slice(accounts, start, end), id);
        }
    }

    function _close(uint256 id) internal {
        vm.prank(officerA);
        registry.closeSession(id);
    }

    function _confirm(uint256 id) internal {
        vm.prank(officerB);
        registry.confirmSession(id);
    }

    /// @dev A whole meeting: create, mint, close and confirm. Time then moves past the
    ///      session window, so the next meeting counts too.
    function _meeting(uint256 id, address[] memory attendees) internal {
        _countedMeeting(id, attendees);
        skip(SESSION_WINDOW);
    }

    /// @dev Like `_meeting` but leaves time at the confirmation.
    function _countedMeeting(uint256 id, address[] memory attendees) internal {
        _createSession(id, 300);
        _mintAll(id, attendees);
        _close(id);
        _confirm(id);
    }

    // -------------------------------------------------------------------------
    // Lists
    // -------------------------------------------------------------------------

    function _list(address a) internal pure returns (address[] memory out) {
        out = new address[](1);
        out[0] = a;
    }

    /// @dev `count` distinct addresses.
    function _members(uint256 count) internal pure returns (address[] memory out) {
        out = new address[](count);
        for (uint256 i = 0; i < count; ++i) {
            out[i] = address(uint160(0x100000 + i));
        }
    }

    function _slice(address[] memory all, uint256 from, uint256 to) internal pure returns (address[] memory out) {
        out = new address[](to - from);
        for (uint256 i = from; i < to; ++i) {
            out[i - from] = all[i];
        }
    }
}
