/**
 * DEVELOPER NOTE – standalone entry (dist/index.html)
 * This is what runs when you double-click index.html. It always uses the offline transport
 * (built-in synthetic data) and keeps boards in this browser's storage. The 3DDashboard entry is
 * src/widget.ts.
 */
import { createApp } from 'vue';
import { createGateway } from './api/gateway';
import App from './ui/App.vue';
import { localToday } from './ui/format';

/** Standalone entry (index.html): always offline, synthetic data, browser storage. */
createApp(App, { gateway: createGateway({ asOf: localToday() }), mode: 'offline' }).mount('#app');
