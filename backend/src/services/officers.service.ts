import { publicClient } from '../lib/contract';
import { ATTENDANCE_ABI } from '../lib/abi';
import { ADMIN_ROLE } from '../lib/roles';

const contractAddress = process.env.CONTRACT_ADDRESS as `0x${string}`;

/**
 * The current officers, read from the registry (AccessControlEnumerable). Nothing is
 * stored: the chain is the only record, so a stale row can never name an officer.
 * Throws if any read fails.
 */
export async function listOfficers(): Promise<string[]> {
  const count = await publicClient.readContract({
    address: contractAddress,
    abi: ATTENDANCE_ABI,
    functionName: 'getRoleMemberCount',
    args: [ADMIN_ROLE],
  });
  const officers = await Promise.all(
    Array.from({ length: Number(count) }, (_, index) =>
      publicClient.readContract({
        address: contractAddress,
        abi: ATTENDANCE_ABI,
        functionName: 'getRoleMember',
        args: [ADMIN_ROLE, BigInt(index)],
      }),
    ),
  );
  return officers.map((address) => address.toLowerCase());
}
