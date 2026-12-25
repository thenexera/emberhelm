/** What somebody may have at most. 0 means that there is no limit. */
interface Quota { maxServers: number; maxRamGb: number; maxDiskGb: number }

export const quotaFrom = (sent: any): Quota => {
  const amount = (key: keyof Quota) => Math.max(0, Number(sent?.[key]) || 0);
  return { maxServers: amount("maxServers"), maxRamGb: amount("maxRamGb"), maxDiskGb: amount("maxDiskGb") };
};
