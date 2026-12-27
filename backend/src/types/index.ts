export interface AuthUser {
  privyUserId: string;
  /** HMAC of the user's verified school inbox, or null. The raw email never leaves auth. */
  schoolEmailHash: string | null;
  walletAddress: string; // lowercase, the user's Coinbase Smart Wallet (see identity.service)
}

export interface QRPayload {
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

export interface QREnvelope {
  payload: QRPayload;
  signature: `0x${string}`;
}
