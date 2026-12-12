// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GovernanceBase} from "./helpers/GovernanceBase.sol";

/// @dev Standing is read by walking confirmed sessions, so its cost grows with their number.
///      These bounds keep every call far below a block, with room to spare, even for a club
///      that meets twice a week for four years.
contract GasTest is GovernanceBase {
    uint256 private constant SESSIONS = 400;
    uint256 private constant TX_LIMIT = 10_000_000;

    function _history() private {
        address[] memory everyone = new address[](3);
        everyone[0] = alice;
        everyone[1] = bob;
        everyone[2] = carol;
        for (uint256 i = 1; i <= SESSIONS; ++i) {
            _meeting(i, everyone);
            skip(3 days);
        }
    }

    function test_gas_standingAfterFourHundredSessions() public {
        _history();
        uint256 g = gasleft();
        registry.standingOf(alice);
        uint256 used = g - gasleft();
        emit log_named_uint("standingOf, 400 sessions", used);
        assertLt(used, 5_000_000);

        g = gasleft();
        registry.totalStanding();
        used = g - gasleft();
        emit log_named_uint("totalStanding, 400 sessions", used);
        assertLt(used, 5_000_000);
    }

    function test_gas_votingAfterFourHundredSessions() public {
        _history();
        skip(1 hours);
        Proposal memory p = _action(
            address(governor), abi.encodeWithSignature("setVotingPeriod(uint32)", uint32(5 days)), "slower votes"
        );

        uint256 g = gasleft();
        _propose(p, alice);
        uint256 used = g - gasleft();
        emit log_named_uint("propose, 400 sessions", used);
        assertLt(used, TX_LIMIT);

        _toVoting();
        g = gasleft();
        _vote(p.id, alice, FOR);
        used = g - gasleft();
        emit log_named_uint("castVote, 400 sessions", used);
        assertLt(used, TX_LIMIT);
        _vote(p.id, bob, FOR);
        _vote(p.id, carol, FOR);
        _endVoting();

        g = gasleft();
        _queue(p);
        used = g - gasleft();
        emit log_named_uint("queue (reads quorum), 400 sessions", used);
        assertLt(used, TX_LIMIT);
    }

    function test_gas_aMeeting() public {
        _createSession(1, 300);
        address[] memory attendees = _members(200);

        uint256 g = gasleft();
        vm.prank(relay);
        registry.mintBatch(attendees, 1);
        uint256 used = g - gasleft();
        emit log_named_uint("mintBatch of 200", used);
        assertLt(used, TX_LIMIT);

        g = gasleft();
        _close(1);
        used = g - gasleft();
        emit log_named_uint("closeSession", used);
        assertLt(used, 200_000);

        g = gasleft();
        _confirm(1);
        used = g - gasleft();
        emit log_named_uint("confirmSession", used);
        assertLt(used, 200_000);
    }

    function test_gas_singleMint() public {
        _createSession(1, 10);
        uint256 g = gasleft();
        _mint(1, alice);
        uint256 used = g - gasleft();
        emit log_named_uint("mint", used);
        assertLt(used, 150_000);
    }

    function test_gas_voidAndWindowedConfirm() public {
        _history();

        // A confirmation inside the window is dropped and stays cheap.
        _createSession(9001, 300);
        _mintAll(9001, _members(200));
        _close(9001);
        uint256 g = gasleft();
        _confirm(9001);
        uint256 used = g - gasleft();
        emit log_named_uint("confirmSession, dropped by the window", used);
        assertLt(used, 200_000);

        // Voiding is one storage write however many sessions there are.
        g = gasleft();
        vm.prank(address(timelock));
        registry.voidSession(1);
        used = g - gasleft();
        emit log_named_uint("voidSession, 400 sessions", used);
        assertLt(used, 100_000);

        // Reads still cost O(confirmed sessions) with a voided one in the list.
        g = gasleft();
        registry.standingOf(alice);
        used = g - gasleft();
        emit log_named_uint("standingOf, 400 sessions, one voided", used);
        assertLt(used, 5_000_000);
        g = gasleft();
        registry.totalStanding();
        used = g - gasleft();
        emit log_named_uint("totalStanding, 400 sessions, one voided", used);
        assertLt(used, 5_000_000);
    }
}
