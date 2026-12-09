// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ClubDeployment} from "../script/ClubDeployment.sol";
import {ClubBase} from "./helpers/ClubBase.sol";

contract DeployClubTest is ClubBase {
    function deployExternal(Config memory config, address deployer) external {
        _deployClub(config, deployer);
    }

    function test_deployerHoldsNoRoleAnywhere() public view {
        bytes32 timelockAdmin = timelock.DEFAULT_ADMIN_ROLE();
        assertFalse(timelock.hasRole(timelockAdmin, address(this)));
        assertFalse(registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), address(this)));
        assertFalse(registry.hasRole(registry.ADMIN_ROLE(), address(this)));
        assertFalse(registry.hasRole(registry.RELAY_ROLE(), address(this)));
    }

    function test_timelockIsTheOnlyAdminOfTheRegistry() public view {
        assertTrue(registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), address(timelock)));
        assertEq(registry.getRoleMemberCount(registry.DEFAULT_ADMIN_ROLE()), 1);
        assertTrue(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), address(timelock)));
    }

    function test_timelockRoles() public view {
        assertTrue(timelock.hasRole(timelock.PROPOSER_ROLE(), address(governor)));
        assertFalse(timelock.hasRole(timelock.PROPOSER_ROLE(), guardian));
        assertTrue(timelock.hasRole(timelock.CANCELLER_ROLE(), address(governor)));
        assertTrue(timelock.hasRole(timelock.CANCELLER_ROLE(), guardian));
        assertTrue(timelock.hasRole(timelock.EXECUTOR_ROLE(), address(0)));
        assertEq(timelock.getMinDelay(), 1 days);
    }

    function test_registryRoles() public view {
        assertEq(registry.getRoleMemberCount(registry.ADMIN_ROLE()), 2);
        assertEq(registry.getRoleMemberCount(registry.RELAY_ROLE()), 1);
        assertTrue(registry.hasRole(registry.RELAY_ROLE(), relay));
        assertFalse(registry.hasRole(registry.ADMIN_ROLE(), relay));
    }

    function test_governorReadsStandingFromTheRegistry() public view {
        assertEq(address(governor.token()), address(registry));
        assertEq(governor.votingDelay(), 1 hours);
        assertEq(governor.votingPeriod(), 3 days);
    }

    function test_deploy_rejectsAGuardianThatCouldBeTheDeployer() public {
        Config memory config = _config();
        config.guardian = address(0);
        vm.expectRevert(ClubDeployment.BadGuardian.selector);
        this.deployExternal(config, address(this));
        config.guardian = address(this);
        vm.expectRevert(ClubDeployment.BadGuardian.selector);
        this.deployExternal(config, address(this));
    }

    function test_deploy_rejectsTheRelayAsAnOfficer() public {
        Config memory config = _config();
        config.relay = officerA;
        vm.expectRevert(ClubDeployment.RelayIsOfficer.selector);
        this.deployExternal(config, address(this));
    }
}
