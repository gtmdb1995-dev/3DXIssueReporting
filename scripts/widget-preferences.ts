/**
 * Widget settings of dist/widget.html (vite.config.ts uses this plugin for the widget build only):
 * declares the 3DDashboard preferences (UWA `<widget:preferences>`) in the page head, so the admin
 * can fill in the platform values in the widget's settings panel (Edit preferences) without a
 * rebuild: the live switch, the security context, one text setting per value of
 * config/platform-values.json (default: the file's value, TODO_VERIFY in git), and the two hidden
 * settings where the widget keeps its boards and datasets. The real values never go into git;
 * an admin may also put them in the defaultValue attributes of the hosted file.
 * VERIFY in the platform spike that 3DDashboard shows these settings for our widget.
 */
import type { Plugin } from 'vite';
import { LIVE_SETTINGS, valueSettings } from '../src/api/platform-values';

interface Preference {
  readonly name: string;
  readonly type: 'boolean' | 'text' | 'hidden';
  readonly label: string;
  readonly defaultValue: string;
}

/** The two settings the widget writes (src/config-store/widget-preferences.ts, PREFERENCE_NAMES). */
export const HIDDEN_SETTINGS = ['insightBoards', 'insightDatasets'] as const;

/** Every widget setting, in the order the settings panel shows them. */
export function widgetPreferences(): Preference[] {
  return [
    { name: LIVE_SETTINGS.live, type: 'boolean', label: 'Live connection (off: synthetic data only)', defaultValue: 'false' },
    { name: LIVE_SETTINGS.securityContext, type: 'text', label: 'Security context (Role.Organization.CollabSpace)', defaultValue: '' },
    ...valueSettings().map((s) => ({ ...s, type: 'text' as const })),
    ...HIDDEN_SETTINGS.map((name) => ({ name, type: 'hidden' as const, label: '', defaultValue: '' })),
  ];
}

const attr = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The `<widget:preferences>` block. Explicit end tags, so HTML and XML readers agree. */
export function preferencesBlock(prefs: readonly Preference[] = widgetPreferences()): string {
  const rows = prefs.map(
    (p) => `      <widget:preference type="${p.type}" name="${attr(p.name)}" label="${attr(p.label)}" defaultValue="${attr(p.defaultValue)}"></widget:preference>`,
  );
  return ['    <widget:preferences>', ...rows, '    </widget:preferences>'].join('\n');
}

export function widgetPreferencesPlugin(): Plugin {
  return {
    name: 'insight-widget-preferences',
    apply: 'build',
    transformIndexHtml(html) {
      if (!html.includes('<html lang="en">') || !html.includes('</title>')) throw new Error('widget build: unexpected widget.html template');
      // Right after the title, near the top of the file, where an admin finds it.
      return html
        .replace('<html lang="en">', '<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:widget="http://www.netvibes.com/ns/">')
        .replace('</title>', `</title>\n${preferencesBlock()}`);
    },
  };
}
