// Node module-customization hooks: swap the React / React Native / native / notification imports of
// lib/useAwayDetection.ts for the fakes in globalThis.__fakes. Everything else (sqlite-focus, domain) is real.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SQLITE_FOCUS = pathToFileURL(path.resolve(here, '../lib/sqlite-focus.ts')).href;
const MOCKS = {
  react: 'mock:react',
  'react-native': 'mock:react-native',
  '@pulselife/domain': 'mock:domain',
  '../modules/pulselife-interruption/src': 'mock:native',
  './notifications': 'mock:notifications',
};

export function resolve(specifier, context, nextResolve) {
  if (MOCKS[specifier]) return { url: MOCKS[specifier], shortCircuit: true };
  if (specifier === './sqlite-focus') return { url: SQLITE_FOCUS, shortCircuit: true };
  return nextResolve(specifier, context);
}

let domainKeys = null;

export function initialize(keys) {
  domainKeys = keys;
}

export function load(url, context, nextLoad) {
  const mod = (source) => ({ format: 'module', source, shortCircuit: true });
  switch (url) {
    case 'mock:react':
      return mod(`
        export const useRef = (i) => ({ current: i });
        export const useEffect = (fn) => { const c = fn(); if (typeof c === 'function') globalThis.__fakes.cleanups.push(c); };`);
    case 'mock:react-native':
      return mod(`export const AppState = globalThis.__fakes.AppState;`);
    case 'mock:domain': {
      const keys = domainKeys ?? Object.keys(globalThis.__fakes.domain);
      return mod(keys.map((k) => `export const ${k} = globalThis.__fakes.domain[${JSON.stringify(k)}];`).join('\n'));
    }
    case 'mock:native':
      return mod(`export const isScreenInteractive = () => globalThis.__fakes.native.interactive;`);
    case 'mock:notifications':
      return mod(`export const scheduleAwayNudgeNotification = (...a) => globalThis.__fakes.notifications.scheduleAwayNudgeNotification(...a);
                  export const cancelScheduledNotification = (...a) => globalThis.__fakes.notifications.cancelScheduledNotification(...a);`);
    default:
      return nextLoad(url, context);
  }
}
