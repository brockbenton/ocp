import type { User } from '@privy-io/server-auth';
import { Prisma, type Member } from '@prisma/client';
import prisma from '../lib/prisma';
import logger from '../lib/logger';

/**
 * The user's Coinbase Smart Wallet addresses, lowercase, in the order Privy lists them.
 * The identity is the smart wallet, never its embedded owner key or a linked external
 * wallet (#74). The wallet may not be deployed yet; its address is already final.
 */
export function smartWalletsOf(user: Pick<User, 'linkedAccounts'>): string[] {
  return (user.linkedAccounts ?? []).flatMap((account) =>
    account.type === 'smart_wallet' && account.smartWalletType === 'coinbase_smart_wallet'
      ? [account.address.toLowerCase()]
      : [],
  );
}

/**
 * The wallet that identifies this user: the smart wallet already pinned on their member
 * record, otherwise their first smart wallet. Null when they have none.
 */
export async function resolveIdentity(user: Pick<User, 'id' | 'linkedAccounts'>): Promise<string | null> {
  const wallets = smartWalletsOf(user);
  if (wallets.length === 0) return null;

  const member = await prisma.member.findUnique({
    where: { privyUserId: user.id },
    select: { walletAddress: true },
  });
  return member && wallets.includes(member.walletAddress) ? member.walletAddress : wallets[0];
}

/**
 * The member record for an identity, creating it on first use. A record this user
 * made earlier under another wallet keeps its history (tokens stay with that
 * address on-chain) but gives up the Privy link to the identity's record.
 */
export async function findOrCreateMember(
  walletAddress: string,
  privyUserId: string,
  patch: Omit<Prisma.MemberUpdateInput, 'walletAddress' | 'privyUserId' | 'checkIns'> = {},
): Promise<Member> {
  return prisma.$transaction(async (tx) => {
    const previous = await tx.member.findUnique({ where: { privyUserId } });
    if (previous && previous.walletAddress !== walletAddress) {
      await tx.member.update({ where: { id: previous.id }, data: { privyUserId: null } });
      logger.warn({
        msg: 'Moved a Privy link to the identity wallet',
        memberId: previous.id,
        from: previous.walletAddress,
        to: walletAddress,
      });
    }
    return tx.member.upsert({
      where: { walletAddress },
      update: { ...patch, privyUserId },
      create: { ...(patch as Prisma.MemberCreateInput), walletAddress, privyUserId },
    });
  });
}
