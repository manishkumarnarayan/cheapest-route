/** Resolves after `ms`, or rejects as soon as the signal aborts. */
function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(done, ms)
    function done() {
      signal?.removeEventListener('abort', stop)
      resolve()
    }
    function stop() {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', stop, { once: true })
  })
}

/**
 * Runs requests one at a time, with at least `gap` milliseconds between their
 * starts. The public OpenStreetMap servers allow one request per second.
 * This covers one browser tab; it cannot count other visitors.
 */
export function createThrottle(gap: number) {
  let last = -Infinity
  let queue: Promise<unknown> = Promise.resolve()

  return <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const result = queue.then(async () => {
      signal?.throwIfAborted()
      const pause = last + gap - Date.now()
      if (pause > 0) await wait(pause, signal)
      last = Date.now()
      return task()
    })
    // A failed request must not block the ones behind it.
    queue = result.catch(() => {})
    return result
  }
}

/** Stops a request that takes too long, as well as one the app no longer needs. */
export const withTimeout = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
