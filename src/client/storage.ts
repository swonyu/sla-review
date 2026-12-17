// A browser can revoke storage while a review is open. Notify every mounted
// view immediately and keep the draft available until the user closes it.
const unavailable = new AbortController();

export function isReadOnly() {
  return unavailable.signal.aborted;
}

export function disableStorage() {
  unavailable.abort();
}

export function subscribeStorage(onChange: () => void) {
  unavailable.signal.addEventListener('abort', onChange);
  return () => unavailable.signal.removeEventListener('abort', onChange);
}
