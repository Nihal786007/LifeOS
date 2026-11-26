type Locks = Pick<LockManager, "request">;
type StoragePort = Pick<Storage, "getItem" | "setItem">;

/** One claim per workspace, local date and briefing. No transcript is stored. */
export async function dailySpeech(locks: Locks | undefined, storage: StoragePort, owner: string, date: string,
  kind: "morning" | "evening", play: (onStart: () => void) => Promise<void>) {
  if (!locks) return;
  // One rolling marker per kind and workspace. A future marker also suppresses
  // playback if the device clock moves back.
  const key = `lifeos-echo-${kind}:${owner}`;
  await locks.request(key, { ifAvailable: true }, async lock => {
    if (!lock || (storage.getItem(key) ?? "") >= date) return;
    // Claim before speaking so concurrent tabs and a browser crash cannot
    // announce twice. Unstarted playback can be retried after a user gesture.
    const previous = storage.getItem(key);
    storage.setItem(key, date);
    let started = false;
    try { await play(() => { started = true; }); }
    finally { if (!started) storage.setItem(key, previous ?? ""); }
  });
}
