// The throwaway project of the tests of `kit undo` and `kit redo`.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { project as anyProject } from './iterate-project.mjs';

// The project of the request: scripts/after-merge.sh copies the app to a live folder next to it. It fails while
// a file `down` is there. Every run is a line in $RUNS
export const PUT_LIVE = 'echo run >> "$RUNS"; [ ! -e "$REAL/../down" ] || { echo "the service does not start"; exit 5; }; mkdir -p "$REAL/../live" && cp app.txt "$REAL/../live/app.txt"';
export function project({ script = PUT_LIVE, ...options } = {}) {
  const p = anyProject({ ...options });
  if (script) p.afterMerge(script);
  const merge = (name = 'search', text = `app with ${name}\n`, header = 'Database change: no') => {
    p.must(['start', name]);
    p.spec(name, {}, header);
    p.change(name, 'app.txt', text);
    p.kit(['merge-anyway', name]);
    return p.git('rev-parse', 'HEAD');
  };
  const live = () => readFileSync(join(p.root, 'live/app.txt'), 'utf8');
  const runs = () => (existsSync(p.env.RUNS) ? readFileSync(p.env.RUNS, 'utf8').trim().split('\n').length : 0);
  const down = (yes) => (yes ? writeFileSync(join(p.root, 'down'), '') : rmSync(join(p.root, 'down')));
  const look = (live_, how = 'opened the app', name = 'search') => p.must(['iterate', 'handover', name, '--live', live_, how]);
  // What the owner reads: never "undone" while the live app was not seen
  const list = () => p.must(['features']);
  const state = (name = 'search') => p.feature(name).state;
  const head = () => p.git('rev-parse', 'HEAD');
  return { ...p, merge, live, runs, down, look, list, state, head };
}
export const finished = /^Undone \(/m;
