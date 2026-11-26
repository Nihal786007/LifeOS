export const RESTORE_FILE_TIMEOUT_MS = 15_000;

/** Read the selected file once. Cancellation stops I/O and retires the caller's inspection. */
export function readRestoreFile(file: File, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const failed = () => reject(new Error("Backup file read did not complete."));
    const stop = () => {
      clean();
      if (reader.readyState === FileReader.LOADING) reader.abort();
      failed();
    };
    const clean = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      reader.onload = reader.onerror = reader.onabort = null;
    };
    const timer = setTimeout(stop, RESTORE_FILE_TIMEOUT_MS);
    signal.addEventListener("abort", stop, { once: true });
    reader.onload = () => {
      clean();
      const result = reader.result;
      if (!(result instanceof ArrayBuffer) || result.byteLength !== file.size) { failed(); return; }
      resolve(new TextDecoder().decode(result));
    };
    reader.onerror = reader.onabort = () => { clean(); failed(); };
    try { reader.readAsArrayBuffer(file); }
    catch { clean(); failed(); }
  });
}
