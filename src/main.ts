/**
 * Entry point of the standalone page (dist/index.html): mounts the app offline.
 */
import { createApp } from 'vue';
import { createGateway } from './api/gateway';
import App from './ui/App.vue';
import { localToday } from './ui/format';

/** Standalone entry (index.html): always offline, synthetic data, browser storage. */
createApp(App, { gateway: createGateway({ asOf: localToday() }), mode: 'offline' }).mount('#app');
