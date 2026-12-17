// Let a short-lived local check close its database and remove its temporary
// files before handling an interruption. Never report a cancelled run as a pass.
export class Interrupted extends Error {
  constructor(readonly exitCode: number) {
    super('Check interrupted.');
  }
}

export async function interruptible<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = () => controller.abort(new Interrupted(130));
  const terminate = () => controller.abort(new Interrupted(143));
  // The package runner may forward a terminal signal more than once.
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    return await work(signal);
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    signal.throwIfAborted();
  }
}
