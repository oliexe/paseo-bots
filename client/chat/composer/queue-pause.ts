// The message queue outlives a mounted composer. Its stop and failure-pause states must too.
const paused = new Set<string>();
const failedPaused = new Set<string>();
const listeners = new Set<() => void>();

function update(set: Set<string>, key: string, value: boolean): void {
  if (set.has(key) === value) return;
  if (value) set.add(key); else set.delete(key);
  for (const listener of listeners) listener();
}

export function isQueuePaused(key: string): boolean { return paused.has(key); }
export function setQueuePaused(key: string, value: boolean): void { update(paused, key, value); }
export function isQueueFailedPaused(key: string): boolean { return failedPaused.has(key); }
export function setQueueFailedPaused(key: string, value: boolean): void { update(failedPaused, key, value); }
export function subscribeQueuePause(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
