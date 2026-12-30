/** Runs something at most once per `ms`, however often it is asked for, and never forgets the last. */
export function spaced(ms: number, run: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    ask: () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        run();
      }, ms);
    },
    now: () => {
      cancel();
      run();
    },
    cancel,
  };
}
