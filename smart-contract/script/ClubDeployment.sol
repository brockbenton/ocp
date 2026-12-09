// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AttendanceRegistry} from "../src/AttendanceRegistry.sol";
import {ClubGovernor} from "../src/ClubGovernor.sol";
import {ClubTimelock} from "../src/ClubTimelock.sol";

/// @notice The bootstrap, shared by the deploy script and the tests so both run the same code.
abstract contract ClubDeployment {
    struct Config {
        address relay;
        address guardian;
        address[] officers;
        string baseCid;
        uint256 halfLife;
        uint256 timelockDelay;
        uint256 guardianTerm;
        ClubGovernor.Settings governor;
    }

    struct Club {
        ClubTimelock timelock;
        AttendanceRegistry registry;
        ClubGovernor governor;
    }

    error BadGuardian();
    error RelayIsOfficer();
    error DeployerCannotHoldRole();
    error HandoffIncomplete(string check);

    /// @dev Fast on purpose: 1 hour to read a proposal, 3 days to vote, 1 day in the Timelock.
    function _defaultSettings() internal pure returns (ClubGovernor.Settings memory) {
        return ClubGovernor.Settings({
            votingDelay: 1 hours, votingPeriod: 3 days, proposalThreshold: 30e18, quorumNumerator: 10, minQuorum: 100e18
        });
    }

    /// @notice Deploys the club and hands control to governance. `deployer` is the broadcasting
    ///         wallet; it is a temporary Timelock admin and renounces before this returns.
    function _deployClub(Config memory config, address deployer) internal returns (Club memory club) {
        if (config.guardian == address(0) || config.guardian == deployer) revert BadGuardian();
        for (uint256 i = 0; i < config.officers.length; ++i) {
            if (config.officers[i] == config.relay) revert RelayIsOfficer();
        }

        // The Governor does not exist yet, so the deployer administers the Timelock for now.
        club.timelock = new ClubTimelock(
            config.timelockDelay,
            new address[](0),
            _anyone(),
            deployer,
            config.guardian,
            block.timestamp + config.guardianTerm
        );
        club.registry = new AttendanceRegistry(
            address(club.timelock), config.officers, config.relay, config.baseCid, config.halfLife
        );
        club.governor = new ClubGovernor(club.registry, club.timelock, config.governor);

        club.timelock.grantRole(club.timelock.PROPOSER_ROLE(), address(club.governor));
        club.timelock.grantRole(club.timelock.CANCELLER_ROLE(), address(club.governor));
        club.timelock.renounceRole(club.timelock.DEFAULT_ADMIN_ROLE(), deployer);

        _verifyHandoff(club, config, deployer);
    }

    /// @dev Fails the whole deployment unless governance ended up as the only authority.
    function _verifyHandoff(Club memory club, Config memory config, address deployer) internal view {
        ClubTimelock timelock = club.timelock;
        AttendanceRegistry registry = club.registry;
        address governor = address(club.governor);
        address timelockAddress = address(timelock);

        if (
            timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), deployer)
                || registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), deployer)
                || registry.hasRole(registry.ADMIN_ROLE(), deployer)
                || registry.hasRole(registry.RELAY_ROLE(), deployer)
        ) revert DeployerCannotHoldRole();
        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), timelockAddress)) {
            revert HandoffIncomplete("registry admin is the timelock");
        }
        if (timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), timelockAddress) == false) {
            revert HandoffIncomplete("timelock administers itself");
        }
        if (
            !timelock.hasRole(timelock.PROPOSER_ROLE(), governor)
                || timelock.hasRole(timelock.PROPOSER_ROLE(), config.guardian)
        ) {
            revert HandoffIncomplete("only the governor proposes");
        }
        if (
            !timelock.hasRole(timelock.CANCELLER_ROLE(), governor)
                || !timelock.hasRole(timelock.CANCELLER_ROLE(), config.guardian)
        ) {
            revert HandoffIncomplete("governor and guardian cancel");
        }
        if (!timelock.hasRole(timelock.EXECUTOR_ROLE(), address(0))) {
            revert HandoffIncomplete("anyone executes");
        }
    }

    function _anyone() private pure returns (address[] memory executors) {
        executors = new address[](1);
    }
}
