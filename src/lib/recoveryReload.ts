/** A local panel can reload the window only after the document owner releases the draft guard. */
let guard: () => Promise<void> = async () => {};

export function setRecoveryReloadGuard(check: () => Promise<void>): void {
  guard = check;
}

export async function reloadRecoveredWindow(): Promise<void> {
  await guard();
  window.location.reload();
}
