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
    body: "A DAO is a group that runs on rules written into smart contracts, not on one person's say-so. Members vote on proposals, and the votes and results are public. Each DAO picks how votes are counted. Some give one vote per token and some let you hand your vote to someone else. When a vote passes, the contract carries it out, so nobody has to trust an admin to follow through.",
  },
  {
    id: 'dao-vs-firm',
    title: 'When does a DAO beat a normal club board?',
    body: "Two cases. First, when you want records nobody can quietly change. Attendance and votes sit on a public chain, not in a spreadsheet an officer can edit. Second, when you want the rules to bind officers too. Here, officers can't add or remove each other without a vote. A small club with no disputes can keep using a Google Form. This pays off when attendance should count toward decisions and the records need to outlast each year's officers.",
  },
  {
    id: 'ocp-structure',
    title: 'How does OCP design its DAO structure?',
    body: "You check in at a meeting and get an attendance token. It can't be transferred. Once two officers sign off on the attendee list, each person on it earns 10 Standing. Standing is your voting power. It can't be bought, sold or delegated, and the only way to earn it is to show up. It fades with a 180-day half-life: 100 Standing becomes 50 after six months without a new meeting. Your attendance history never fades. Officers are chosen by proposal, and a passed proposal waits two days before it runs.",
  },
  {
    id: 'why-ocp',
    title: 'Why OCP for university organizations?',
    body: "Student clubs lose their officers every year, and the attendance records usually go with them. OCP keeps them onchain, where the next board can read them. Members sign in with email through Privy and get a wallet without needing to know about crypto first. It's also a low-stakes way to learn how wallets and voting work.",
  },
  {
    id: 'earn-standing',
    title: 'How do I earn Standing?',
    body: "Go to meetings. Each one you attend that two officers confirm gives you 10 Standing. You need an attendance token first, which you get by scanning the QR code at the meeting. The code expires after 5 minutes, so scan it in the room.",
  },
  {
    id: 'standing-decay',
    title: 'Why does Standing decay?',
    body: "So that voting power follows who is active now, not who joined first. If you stop coming, your influence shrinks a little each day. If you keep coming, it stays steady. It never drops to zero abruptly, and your lifetime attendance count stays.",
  },
  {
    id: 'officers-fake',
    title: 'Can officers fake attendance?',
    body: "Not alone. One officer closes the session with the attendee list, and a different officer has to confirm it before anyone gets Standing. The lists are public. Two officers who agree to lie could still approve a fake meeting, so members can vote to revoke Standing if that happens.",
  },
  {
    id: 'voting-cost',
    title: 'Does it cost anything to vote?',
    body: "No. Votes are signed in your wallet and sent for you. Creating a proposal needs 30 Standing and a small amount of ETH for the transaction fee.",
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
