// One save at a time, and never a lost press: what arrives while one is on its way waits, and only the newest of it is
// sent next.

export function latestOnly(save: (value: string) => Promise<unknown>, refused: (problem: Error) => void) {
  let waiting: string | null = null
  let running: string | null = null

  const run = async (value: string) => {
    running = value
    try {
      await save(value)
    } catch (problem) {
      // what was typed after a refused value was built on it
      waiting = null
      refused(problem as Error)
    }
    const next = waiting
    waiting = null
    running = null
    if (next !== null && next !== value) await run(next)
  }

  const push = (value: string) => {
    if (running === null) void run(value)
    else waiting = value === running ? null : value
  }
  push.busy = () => running !== null
  return push
}
