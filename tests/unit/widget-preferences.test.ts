// @vitest-environment node
// The widget settings the build declares in widget.html (scripts/widget-preferences.ts).
import { describe, expect, it } from 'vitest';
import { HIDDEN_SETTINGS, preferencesBlock, widgetPreferences } from '../../scripts/widget-preferences';
import { PREFERENCE_NAMES } from '../../src/config-store/widget-preferences';
import { valueSettings } from '../../src/api/platform-values';

describe('widget settings (3DDashboard preferences)', () => {
  it('live switch first and off, then the security context, the values and the two hidden ones', () => {
    const prefs = widgetPreferences();
    expect(prefs[0]).toMatchObject({ name: 'liveConnection', type: 'boolean', defaultValue: 'false' });
    expect(prefs[1]).toMatchObject({ name: 'securityContext', type: 'text', defaultValue: '' });
    expect(prefs.slice(2, -2).map((p) => p.name)).toEqual(valueSettings().map((s) => s.name));
    expect(prefs.slice(-2).map((p) => [p.name, p.type])).toEqual(HIDDEN_SETTINGS.map((n) => [n, 'hidden']));
  });

  it('the hidden settings are exactly the two the widget writes (CLAUDE.md rule 1)', () => {
    expect([...HIDDEN_SETTINGS].sort()).toEqual(Object.values(PREFERENCE_NAMES).sort());
  });

  it('escapes the attribute text', () => {
    const block = preferencesBlock([{ name: 'x', type: 'text', label: 'a "b" <c> & d', defaultValue: '' }]);
    expect(block).toContain('label="a &quot;b&quot; &lt;c&gt; &amp; d"');
    expect(block.startsWith('    <widget:preferences>')).toBe(true);
  });
});
