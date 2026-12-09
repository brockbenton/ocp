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
    body: "A DAO is a group that runs on rules written into smart contracts, not on one person's say-so. Members vote on proposals, the votes are public, and the contract carries out the result.",
  },
  {
    id: 'ocp-structure',
    title: 'How does OCP design its DAO structure?',
    body: "You check in at a meeting and get a token that can't be transferred. Once two officers confirm the attendee list, each person on it earns 10 Standing, which is your voting power. Standing can't be bought, sold or delegated, and it fades with a 180-day half-life if you stop showing up. Your attendance history never fades.",
  },
  {
    id: 'earn-standing',
    title: 'How do I earn Standing?',
    body: 'Go to meetings. Scan the QR code in the room, which expires after 5 minutes, to get your attendance token. When two officers confirm the list, you earn 10 Standing for that meeting.',
  },
  {
    id: 'voting',
    title: 'How does voting and proposals work?',
    body: 'Anyone with Standing can vote, and it costs nothing. You sign in your wallet and OCP sends it for you. To create a proposal you need 30 Standing and a little ETH for the fee. Voting opens a day after a proposal is posted and runs for seven days. If it passes, it waits two more days and then runs.',
  },
  {
    id: 'why-ocp',
    title: 'Why OCP for university organizations?',
    body: 'Student clubs lose their officers every year, and the attendance records usually go with them. OCP keeps them onchain, where the next board can read them, and members sign in with email without needing to know crypto first.',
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
export const CONTRACT_EXPLORER_URL = `${BASESCAN_URL}/address/${CONTRACT_ADDRESS}`;
