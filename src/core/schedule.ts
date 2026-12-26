// Use wall-clock UTC across restarts. A backwards jump requests a fresh checkpoint.
export function backupWindow(minutes: number, last?: string, now = Date.now()) {
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 10080) throw new Error('Invalid backup interval');
  const previous = last ? Date.parse(last) : NaN;
  if (!Number.isFinite(previous) || previous > now) {
    return { due: true, lastChecked: null, nextDue: null };
  }
  const deadline = previous + minutes * 60000;
  if (!Number.isFinite(new Date(deadline).valueOf())) throw new Error('Invalid schedule');
  return { due: now >= deadline, lastChecked: new Date(previous).toISOString(), nextDue: new Date(deadline).toISOString() };
}
