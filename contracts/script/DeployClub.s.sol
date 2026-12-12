// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";

import {ClubDeployment} from "./ClubDeployment.sol";

/// @notice Deploys Timelock, registry and Governor, then hands control to governance. The
///         guardian is a founders' Safe that can only cancel, for at most 120 days.
///         Env: RELAY_WALLET, GUARDIAN_SAFE, OFFICERS (comma-separated), BASE_CID,
///         HALF_LIFE_DAYS (default 180).
contract DeployClub is Script, ClubDeployment {
    error GuardianMustBeContract(address guardian);

    function run() external returns (Club memory club) {
        Config memory config = Config({
            relay: vm.envAddress("RELAY_WALLET"),
            guardian: vm.envAddress("GUARDIAN_SAFE"),
            officers: vm.envAddress("OFFICERS", ","),
            baseCid: vm.envString("BASE_CID"),
            halfLife: vm.envOr("HALF_LIFE_DAYS", uint256(180)) * 1 days,
            timelockDelay: 1 days,
            guardianTerm: 120 days,
            governor: _defaultSettings()
        });
        // The override exists for local and test networks.
        if (config.guardian.code.length == 0 && !vm.envOr("ALLOW_EOA_GUARDIAN", false)) {
            revert GuardianMustBeContract(config.guardian);
        }

        (, address deployer,) = vm.readCallers();
        vm.startBroadcast();
        club = _deployClub(config, deployer);
        vm.stopBroadcast();

        console.log("ClubTimelock:      ", address(club.timelock));
        console.log("AttendanceRegistry:", address(club.registry));
        console.log("ClubGovernor:      ", address(club.governor));
    }
}
