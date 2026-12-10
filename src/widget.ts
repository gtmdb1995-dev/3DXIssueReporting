/**
 * 3DDashboard entry (widget.html). Inside 3DDashboard the widget keeps its boards and datasets
 * in its own widget preferences and, only when the live connection is switched on and every
 * endpoint is verified, reads from the platform. Otherwise it shows the synthetic data, with a
 * banner that says why. VERIFY the widget object and loader in the platform spike.
 */
import { createApp } from 'vue';
import { createGateway, createLiveGateway, liveProblems, platformConfig, type AmdRequire, type ReadOnlyGateway } from './api/gateway';
import { widgetPreferenceStorage, type WidgetPreferences } from './config-store/widget-preferences';
import App from './ui/App.vue';
import { localToday } from './ui/format';
import { useSettingsStorage } from './ui/stores';

interface DashboardWidget extends WidgetPreferences {
  addEvent?(event: string, handler: () => void): void;
}
const host = globalThis as unknown as { widget?: DashboardWidget; require?: AmdRequire };

function mount(gateway: ReadOnlyGateway, mode: 'offline' | 'live', banner?: string) {
  createApp(App, { gateway, mode, ...(banner ? { banner } : {}) }).mount('#app');
}
const offline = () => createGateway({ asOf: localToday() });

async function start(widget: DashboardWidget) {
  useSettingsStorage(widgetPreferenceStorage(widget, platformConfig.preferences.maxBytes));
  const problems = liveProblems();
  if (problems.length) {
    const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
    mount(offline(), 'offline', `Live connection not active: ${problems[0]}${more}. Showing synthetic data.`);
    return;
  }
  try {
    // Read-only: the user picks the security context in the widget preferences (VERIFY the
    // preference definition when the widget is registered as an Additional App).
    const ctx = widget.getValue('securityContext');
    const securityContext = typeof ctx === 'string' && ctx.trim() ? ctx : undefined;
    mount(await createLiveGateway({ amdRequire: host.require, ...(securityContext ? { securityContext } : {}) }), 'live');
  } catch (err) {
    mount(offline(), 'offline', `Could not connect to the platform (${err instanceof Error ? err.message : String(err)}). Showing synthetic data.`);
  }
}

const widget = host.widget;
if (!widget) {
  // Opened outside 3DDashboard (e.g. from a folder): same as index.html, with a note.
  mount(offline(), 'offline', 'This is the 3DDashboard version, opened outside 3DDashboard. Showing synthetic data; settings stay in this browser.');
} else if (typeof widget.addEvent === 'function') {
  widget.addEvent('onLoad', () => void start(widget));
} else {
  void start(widget);
}
