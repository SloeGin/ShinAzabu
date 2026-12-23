// One paced queue for what the process posts in bulk (avatars, picture parts). The office lets a mod post 20 messages a
// second and drops the rest; 14 a second here leaves room for the list, conversations and answers.

const AT_ONCE = 2;

/**
 * @param {{ timers: { setTimeout: Function, clearTimeout: Function }, perSecond?: number }} o
 * push(fn, { tag, first }): runs fn in its turn (first: ahead of what waits without it); drop(tag): what waits under
 * that tag is not run; clear(): nothing that waits is.
 */
export function createPacer({ timers, perSecond = 14 }) {
  const every = Math.ceil((1000 * AT_ONCE) / perSecond);
  let queue = [];
  let timer = null;
  let left = AT_ONCE; // how many may still run before the next tick

  function drain() {
    while (left > 0 && queue.length) {
      left--;
      queue.shift().fn();
    }
    if (left < AT_ONCE && !timer) timer = timers.setTimeout(tick, every);
  }
  function tick() {
    timer = null;
    left = AT_ONCE;
    drain();
  }

  return {
    push(fn, { tag = null, first = false } = {}) {
      const item = { fn, tag, first };
      const at = first ? queue.findIndex((x) => !x.first) : -1;
      if (at < 0) queue.push(item);
      else queue.splice(at, 0, item);
      drain();
    },
    drop(tag) { queue = queue.filter((x) => x.tag !== tag); },
    clear() { queue = []; },
  };
}
