/**
 * Runs one task at a time and drops calls that arrive meanwhile. A disabled button is not enough
 * for charging: React disables it on the next render, and a held Enter key clicks ~30 times/s.
 */
export function createSingleFlight(): (task: () => Promise<void>) => Promise<boolean> {
  let running = false;
  return async (task) => {
    if (running) return false;
    running = true;
    try {
      await task();
      return true;
    } finally {
      running = false;
    }
  };
}
