/**
 * Reads a log range in fixed-size chunks, because RPC providers cap how many blocks one
 * `getLogs` may span. A few chunks run at once; results keep chunk order.
 */
export async function scanInChunks<T>(
  fromBlock: bigint,
  toBlock: bigint,
  chunkSize: bigint,
  fetchRange: (from: bigint, to: bigint) => Promise<T[]>,
  concurrency = 4,
): Promise<T[]> {
  const ranges: [bigint, bigint][] = [];
  for (let from = fromBlock; from <= toBlock; from += chunkSize) {
    const to = from + chunkSize - BigInt(1);
    ranges.push([from, to > toBlock ? toBlock : to]);
  }
  const results: T[][] = new Array(ranges.length);
  let next = 0;
  const worker = async () => {
    while (next < ranges.length) {
      const index = next++;
      results[index] = await fetchRange(ranges[index][0], ranges[index][1]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ranges.length) }, worker));
  return results.flat();
}
