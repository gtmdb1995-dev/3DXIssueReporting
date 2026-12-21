/**
 * 3DDashboard entry (widget.html). Inside 3DDashboard the widget keeps its boards and datasets
 * in its own widget preferences, and reads its platform values (3DSpace address, paths, attribute
 * names) from the settings the admin filled in (Edit preferences). Only when the setting "Live
 * connection" is on and every address and path is filled in without TODO_VERIFY does it read from
 * the platform. Otherwise it shows the synthetic data, with a banner that says why. VERIFY the
 * widget object, its settings panel and the loader in the platform spike.
 */
import { createApp } from 'vue';
import {
  createGateway,
  createLiveGateway,
  LIVE_SETTINGS,
  liveProblems,
  platformConfig,
  usePlatformValues,
  valuesFromSettings,
  type AmdRequire,
  type ReadOnlyGateway,
} from './api/gateway';
import { widgetPreferenceStorage, type WidgetPreferences } from './config-store/widget-preferences';
import App from './ui/App.vue';
import { localToday } from './ui/format';
import { useSettingsStorage } from './ui/stores';

interface DashboardWidget extends WidgetPreferences {
  addEvent?(event: string, handler: () => void): void;
  /** The widget's own container, when 3DDashboard puts the page body inside its frame. */
  body?: unknown;
}
const host = globalThis as unknown as { widget?: DashboardWidget; require?: AmdRequire };

/** Start-up steps in the browser console (F12), to see how far the widget got inside 3DDashboard. */
const log = (message: string) => console.info(`[Insight widget] ${message}`);

/** Where the app goes: #app, else the widget's container, else a new element in the body. */
function mountTarget(): Element {
  const app = document.getElementById('app');
  if (app) return app;
  const el = document.createElement('div');
  el.id = 'app';
  const container = host.widget?.body;
  (container instanceof Element ? container : document.body).appendChild(el);
  return el;
}

function mount(gateway: ReadOnlyGateway, mode: 'offline' | 'live', banner?: string) {
  createApp(App, { gateway, mode, ...(banner ? { banner } : {}) }).mount(mountTarget());
  log(`started (${mode})${banner ? `: ${banner}` : ''}`);
}
const offline = () => createGateway({ asOf: localToday() });

/** Reads the boards and datasets from the widget preferences (again). */
const usePreferences = (widget: DashboardWidget) => useSettingsStorage(widgetPreferenceStorage(widget, platformConfig.preferences.maxBytes));

/** The setting "Live connection" (a 3DDashboard boolean setting: "true" or true when ticked). */
const switchedOn = (widget: DashboardWidget) => {
  const v = widget.getValue(LIVE_SETTINGS.live);
  return v === true || v === 'true';
};

async function start(widget: DashboardWidget) {
  usePreferences(widget);
  // The platform values as entered in the widget settings; empty ones keep their TODO_VERIFY default.
  usePlatformValues(valuesFromSettings((name) => widget.getValue(name)));
  const problems = switchedOn(widget) ? liveProblems() : ['the widget setting "Live connection" is off'];
  if (problems.length) {
    const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
    mount(offline(), 'offline', `Live connection not active: ${problems[0]}${more}. Showing synthetic data.`);
    return;
  }
  try {
    // Read-only: the user picks the security context in the widget settings (declared by the
    // build in widget.html; VERIFY when the widget is registered as an Additional App).
    const ctx = widget.getValue(LIVE_SETTINGS.securityContext);
    const securityContext = typeof ctx === 'string' && ctx.trim() ? ctx : undefined;
    mount(await createLiveGateway({ amdRequire: host.require, ...(securityContext ? { securityContext } : {}) }), 'live');
  } catch (err) {
    mount(offline(), 'offline', `Could not connect to the platform (${err instanceof Error ? err.message : String(err)}). Showing synthetic data.`);
  }
}

/** How long to wait for onLoad before starting anyway (it may have fired before this script ran). */
const ONLOAD_WAIT_MS = 3000;

const widget = host.widget;
log(`loaded; widget object: ${widget ? 'yes' : 'no'}; AMD require: ${typeof host.require === 'function' ? 'yes' : 'no'}`);
if (!widget) {
  // Opened outside 3DDashboard (e.g. from a folder): same as index.html, with a note.
  mount(offline(), 'offline', 'This is the 3DDashboard version, opened outside 3DDashboard. Showing synthetic data; settings stay in this browser.');
} else {
  let started = false;
  const startOnce = (why: string) => {
    if (started) return;
    started = true;
    log(`starting (${why})`);
    start(widget).catch((err: unknown) => console.error('[Insight widget] start failed', err));
  };
  if (typeof widget.addEvent === 'function') {
    widget.addEvent('onLoad', () => {
      if (started) {
        // Started by the timer below: the preferences may only be ready now, so read the boards
        // again. The platform values are read once; a reload of the widget picks up late ones.
        log('onLoad after start: reading the preferences again');
        usePreferences(widget);
        return;
      }
      startOnce('onLoad');
    });
    setTimeout(() => startOnce(`no onLoad within ${ONLOAD_WAIT_MS / 1000} s`), ONLOAD_WAIT_MS);
  } else {
    startOnce('no addEvent');
  }
}
