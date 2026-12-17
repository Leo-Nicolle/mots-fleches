import Plausible, { EventOptions } from 'plausible-tracker';
import type { FillMode } from './fillSession';
import type { GridStage } from './gridProgress';
import type { HistoryLabel } from './history';

export const plausible = Plausible({
  domain: 'motsflex.com',
  hashMode: false,
  trackLocalhost: false,
  apiHost: 'https://motsflex.com/plausible'
});

function isLoggedIn(): boolean {
  const mode = localStorage.getItem('db-mode');
  return mode === 'remote' || mode === 'supadb';
}

function postEvent(eventName: string, options?: EventOptions) {
  const { props, ...rest } = options || {};
  return new Promise((resolve, reject) => {
    plausible.trackEvent(eventName, {
      callback: resolve,
      props: { loggedin: isLoggedIn(), ...props },
      ...rest
    });
  });
}

const { trackEvent, trackPageview, } = plausible;

function trackPageviewForRoute(name: string, routePath?: string) {
  const path = routePath ?? (name === 'home' ? '/' : `/${name}`);
  trackPageview(
    { url: `${window.location.origin}${path}` },
    { props: { loggedin: isLoggedIn() } }
  );
}

/** The user is on this way of filling the grid (by hand is the default: sent only when they come back to it). */
export function trackFillMode(mode: FillMode) {
  postEvent('fill-mode', { props: { mode } });
}

type SolverMode = Exclude<FillMode, 'hand'>;

/** The solver was asked for a theme build, one assisted word or an automatic fill. */
export function trackFillRun(mode: SolverMode) {
  postEvent('fill-run', { props: { mode } });
}

/**
 * How that run ended. `cut`: stopped before a verdict, so not a dead end;
 * `no-other`: "another one" found nothing new, the previous proposal still holds.
 * A run without a result was left before its end.
 */
export function trackFillResult(mode: SolverMode, status: 'solved' | 'unsolved' | 'cut' | 'no-other') {
  postEvent('fill-result', { props: { mode, status } });
}

const trackedActions = new Set<HistoryLabel>();

/** An edit of the grid, by kind: sent once per kind each time a grid is opened. */
export function trackEditorAction(action: HistoryLabel) {
  if (trackedActions.has(action)) return;
  trackedActions.add(action);
  postEvent('editor-action', { props: { action } });
}

/** A grid was opened: its actions count again, and its stages start from what is already done. */
export function trackGridOpened() {
  trackedActions.clear();
  knownStages = null;
}

const stageEvents: { stage: GridStage; event: string }[] = [
  { stage: 'filled', event: 'grid-filled' },
  { stage: 'valid', event: 'grid-valid' },
  { stage: 'arrows', event: 'grid-arrows' },
  { stage: 'definitions', event: 'grid-definitions' },
  { stage: 'completed', event: 'grid-completed' },
];
let knownStages: Set<GridStage> | null = null;

/**
 * Send the stages reached since the last call. The first call after a grid is
 * opened only notes what was already done. A stage undone then redone is sent again.
 */
export function trackGridStages(stages: Set<GridStage>) {
  if (knownStages) {
    for (const s of stageEvents) if (stages.has(s.stage) && !knownStages.has(s.stage)) postEvent(s.event);
  }
  knownStages = stages;
}

const PULSE_INTERVAL = 5 * 60 * 1000; // 5 minutes
const PULSE_DEBOUNCE = 2000; // 2 seconds after last activity
let editPulseTimer: ReturnType<typeof setTimeout> | null = null;
let lastPulseSent = 0;

export function trackEditingActivity(context: 'grid' | 'style') {
  if (editPulseTimer) clearTimeout(editPulseTimer);
  editPulseTimer = setTimeout(() => {
    const now = Date.now();
    if (now - lastPulseSent >= PULSE_INTERVAL) {
      lastPulseSent = now;
      postEvent('editing-active', { props: { context } });
    }
  }, PULSE_DEBOUNCE);
}

export { trackEvent, trackPageview, postEvent, trackPageviewForRoute };
