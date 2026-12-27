/**
 * EIP-712 definitions for check-in. Every signature is bound to one chain and one
 * registry, so it cannot be replayed on another deployment (#56).
 * `backend/src/lib/typedData.ts` is the copy the server verifies with; keep both identical.
 */
export const CHECK_IN_DOMAIN_NAME = 'OCP Check-In';
export const CHECK_IN_DOMAIN_VERSION = '1';

export function checkInDomain(chainId: number, registry: `0x${string}`) {
  return {
    name: CHECK_IN_DOMAIN_NAME,
    version: CHECK_IN_DOMAIN_VERSION,
    chainId,
    verifyingContract: registry,
  } as const;
}

export const CHECK_IN_TYPES = {
  /** Signed by the QR key and shown on the projector. */
  CheckInQR: [
    { name: 'sessionId', type: 'uint256' },
    { name: 'issuedAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' },
    { name: 'nonce', type: 'string' },
  ],
  /** Signed by the member who is checking in. */
  CheckIn: [
    { name: 'sessionId', type: 'uint256' },
    { name: 'member', type: 'address' },
    { name: 'signedAt', type: 'uint64' },
  ],
} as const;

/** The same check-in message for a viem account (a smart wallet signs this form). */
export function checkInSignRequest(
  chainId: number,
  registry: `0x${string}`,
  message: { sessionId: string; member: `0x${string}`; signedAt: number },
) {
  return {
    domain: checkInDomain(chainId, registry),
    types: { CheckIn: CHECK_IN_TYPES.CheckIn },
    primaryType: 'CheckIn' as const,
    message: { sessionId: BigInt(message.sessionId), member: message.member, signedAt: BigInt(message.signedAt) },
  };
}
