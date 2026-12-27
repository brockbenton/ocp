import { baseSepolia } from 'viem/chains';

// App brand — change here to rename everywhere.
export const APP_NAME = 'Onchain Club Protocol';
export const APP_SHORT_NAME = 'OCP';

// Club display name. Single-club deployment for now (there is no clubs backend),
// so this is a deployment label; it becomes per-club data with multi-club support.
export const CLUB_NAME = 'Blockchain Club';

// Attendance-percentage color thresholds, shared by the members table and the
// personal-stats page so the "good / ok / low" coloring is consistent.
export const ATTENDANCE_GOOD_PCT = 75;
export const ATTENDANCE_OK_PCT = 50;

// Docs rows on the landing page. Add `body` to fill a row's expanded text.
export const DOC_SECTIONS: { id: string; title: string; body?: string }[] = [
  {
    id: 'what-is-a-dao',
    title: 'What is a DAO?',
    body: "A DAO is an organization whose rules are enforced by smart contracts, not by an administrator. Membership and voting power are recorded onchain. Members vote on proposals in public, and the contract carries out the result.",
  },
  {
    id: 'what-is-standing',
    title: 'What is *Standing*?',
    body: "*Standing* is your voting power in OCP. You earn 10 for each meeting you attend. Scan the QR code in the room to get an attendance token. Once two officers confirm the attendee list, the *Standing* is credited. It can't be bought, sold, transferred or delegated. It decays with a 180-day half-life: 100 becomes 50 after six months without a meeting, and 25 after a year. That keeps seniority from dominating, because influence follows who is active now, and members are ranked from most to least active. Your attendance history never decays.",
  },
  {
    id: 'voting',
    title: 'How do voting and proposals work?',
    body: 'Anyone with *Standing* can vote, and it costs nothing. You sign the vote in your wallet and OCP sends it for you. To create a proposal you need 30 *Standing* and a little ETH for the fee. Voting opens a day after a proposal is posted and runs for seven days. If it passes, it waits two more days and then runs. Officers are chosen the same way, by proposal.',
  },
  {
    id: 'why-ocp',
    title: 'Why OCP for university organizations?',
    body: "Student clubs lose their officers every year, and attendance records end up in Google Forms nobody can find. OCP gives a club a permanent, public record of who showed up, and ties voting power to showing up, not to who joined first. Officers can't add or remove each other without a vote, so a handoff doesn't depend on one person's login.",
  },
];

// External links surfaced across the marketing surface.
export const GITHUB_URL = 'https://github.com/brockbenton/ocp';
// Base Sepolia block explorer (chain 84532). Append `/address/<addr>` or `/tx/<hash>`.
export const BASESCAN_URL = 'https://sepolia.basescan.org';

// The chain the registry is deployed on.
export const CHAIN = baseSepolia;

// Deployed registry, from env; next.config.mjs fails the build without it because
// check-in signatures are bound to this address.
export const CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS as `0x${string}`;
// Governance contracts, from env. They are optional so the rest of the app builds without
// them; the governance pages say so when they are missing.
function optionalAddress(value: string | undefined): `0x${string}` | undefined {
  return /^0x[0-9a-fA-F]{40}$/.test(value ?? '') ? (value as `0x${string}`) : undefined;
}
export const GOVERNOR_ADDRESS = optionalAddress(process.env.NEXT_PUBLIC_GOVERNOR_ADDRESS);
export const TIMELOCK_ADDRESS = optionalAddress(process.env.NEXT_PUBLIC_TIMELOCK_ADDRESS);
// First block of the Governor, so the proposal scan does not start at genesis.
export const GOVERNOR_START_BLOCK = /^\d+$/.test(process.env.NEXT_PUBLIC_GOVERNOR_START_BLOCK ?? '')
  ? BigInt(process.env.NEXT_PUBLIC_GOVERNOR_START_BLOCK!)
  : undefined;
// Governance needs both: without a start block the scan would begin at genesis.
export const GOVERNANCE_READY = GOVERNOR_ADDRESS !== undefined && GOVERNOR_START_BLOCK !== undefined;

export const CONTRACT_EXPLORER_URL = `${BASESCAN_URL}/address/${CONTRACT_ADDRESS}`;
