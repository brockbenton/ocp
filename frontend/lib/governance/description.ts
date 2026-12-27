import { keccak256, toBytes } from 'viem';

export const MAX_TITLE = 120;

/**
 * "# Title", the body, then OpenZeppelin's `#proposer=` suffix, which makes the proposal
 * valid only from this proposer, so nobody can copy it and submit it first.
 */
export function buildDescription(title: string, body: string, proposer: `0x${string}`): string {
  const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  const cleanBody = body.trim();
  return `# ${cleanTitle}\n\n${cleanBody ? `${cleanBody}\n` : ''}#proposer=${proposer.toLowerCase()}`;
}

/** What `queue` and `execute` take in place of the description. */
export function descriptionHash(description: string): `0x${string}` {
  return keccak256(toBytes(description));
}
