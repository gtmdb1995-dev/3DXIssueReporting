// @vitest-environment node
// The values to verify on our platform: config/platform-values.json (defaults, TODO_VERIFY in git)
// and the widget settings that carry the real ones in 3DDashboard. The repository copy keeps
// everything unverified, a mistake in it stops the app, and the lock holds.
import { describe, expect, it, vi } from 'vitest';
import rawEndpoints from '../../config/endpoints.json';
import raw from '../../config/platform-values.json';
import { liveProblems, platformConfig } from '../../src/api/gateway';
import { CONCEPTS, classLabel, conceptOf } from '../../src/api/platform-model';
import { defaultPlatformValues as platformValues, parsePlatformValues, PlatformValuesError, valuesFromSettings, valueSettings, verifiedField, withPaths } from '../../src/api/platform-values';

const clone = (): Record<string, unknown> => JSON.parse(JSON.stringify(raw));

describe('config/platform-values.json', () => {
  it('the repository copy is unverified: address, every path and every attribute carry TODO_VERIFY', () => {
    expect(platformValues.spaceUrl).toBe('TODO_VERIFY');
    for (const p of Object.values(platformValues.paths)) expect(p.startsWith('TODO_VERIFY/')).toBe(true);
    for (const f of Object.values(platformValues.fields)) expect(f.startsWith('TODO_VERIFY:')).toBe(true);
  });

  it('feeds the 3DSpace address into the platform config, so the live lock reports it', () => {
    expect(platformConfig.services).toEqual({ '3dspace': 'TODO_VERIFY' });
    expect(liveProblems(true).join('\n')).toMatch(/service "3dspace": not verified yet/);
  });

  it('every entry has a note on what it is and how to check it', () => {
    const notes = [raw.spaceUrl, ...Object.entries(raw.endpoints), ...Object.entries(raw.attributes)]
      .map((e) => (Array.isArray(e) ? e : ['spaceUrl', e]))
      .filter(([k]) => !String(k).startsWith('_'));
    for (const [k, e] of notes) {
      expect(e, String(k)).toHaveProperty('_what');
      expect(e, String(k)).toHaveProperty('_howToCheck');
    }
  });

  it('every attribute in the file is used by the model, with the field from the file', () => {
    for (const [key, field] of Object.entries(platformValues.fields)) {
      const [concept, name] = key.split('.') as [string, string];
      expect(conceptOf(concept).attributes.find((a) => a.name === name)?.field, key).toBe(field);
    }
    const placeholders = CONCEPTS.flatMap((c) => c.attributes.filter((a) => a.field?.includes('TODO_VERIFY')).map((a) => `${c.name}.${a.name}`));
    expect(placeholders.sort()).toEqual(Object.keys(platformValues.fields).sort());
  });

  it('a verified value is used as typed, without the marker', () => {
    const v = clone() as { spaceUrl: { value: string }; endpoints: Record<string, unknown>; attributes: Record<string, unknown> };
    v.spaceUrl.value = 'https://platform.test/3dspace';
    v.endpoints.issueSearch = { path: 'resources/v1/modeler/dsiss/issue/search' };
    v.attributes['Issue.changeCategory'] = { field: 'Change_CategoryCCMAttr' };
    const parsed = parsePlatformValues(v);
    expect(parsed.spaceUrl).toBe('https://platform.test/3dspace');
    expect(withPaths(rawEndpoints, parsed).endpoints.issueSearch).toEqual({ service: '3dspace', method: 'GET', path: 'resources/v1/modeler/dsiss/issue/search' });
    expect(verifiedField('Issue.changeCategory', parsed)).toBe('Change_CategoryCCMAttr');
  });

  it('refuses a missing or misspelled endpoint, so a typo cannot go unnoticed', () => {
    const missing = clone() as { endpoints: Record<string, unknown> };
    delete missing.endpoints.issueRead;
    expect(() => withPaths(rawEndpoints, parsePlatformValues(missing))).toThrow(/no path for endpoint "issueRead"/);
    const typo = clone() as { endpoints: Record<string, unknown> };
    typo.endpoints.issueSerch = { path: 'x' };
    expect(() => withPaths(rawEndpoints, parsePlatformValues(typo))).toThrow(/unknown endpoint "issueSerch"/);
  });

  it.each([
    ['no schemaVersion', (v: Record<string, unknown>) => delete v.schemaVersion, /schemaVersion/],
    ['an empty address', (v: Record<string, unknown>) => ((v.spaceUrl as { value: string }).value = ' '), /spaceUrl/],
    ['a path that is not text', (v: Record<string, unknown>) => ((v.endpoints as Record<string, unknown>).issueRead = { path: 1 }), /issueRead/],
    ['an attribute without a concept', (v: Record<string, unknown>) => ((v.attributes as Record<string, unknown>).mass = { field: 'm' }), /Concept\.attribute/],
    ['a field over two lines', (v: Record<string, unknown>) => ((v.attributes as Record<string, unknown>)['Item.mass'] = { field: 'a\nb' }), /one line/],
  ])('refuses %s', (_name, change, re) => {
    const v = clone();
    change(v);
    expect(() => parsePlatformValues(v)).toThrow(PlatformValuesError);
    expect(() => parsePlatformValues(v)).toThrow(re);
  });

  it('refuses an attribute the model asks for but the file lacks', () => {
    expect(() => verifiedField('Issue.unknown')).toThrow(/no field for attribute "Issue.unknown"/);
  });
});

describe('classifications Engineering Main Issue and Engineering Sub Issue', () => {
  it.each([
    ['Change_CategoryCCMAttr', 'Change Category'],
    ['External_Input_IDCCMAttr', 'External Input ID'],
    ['Input_MilestoneCCMAttr', 'Input Milestone'],
    ['Issue_NatureCCMAttr', 'Issue Nature'],
    ['Estimated_hoursCCMAttr', 'Estimated hours'],
    ['SubcontractorCCMAttr', 'Subcontractor'],
  ])('shows %s as "%s"', (platformName, label) => {
    expect(classLabel(platformName)).toBe(label);
  });

  it('the four attributes are on the Issue, read from the field in the values file', () => {
    const issue = conceptOf('Issue');
    const attrs = ['changeCategory', 'externalInputId', 'milestoneReview', 'issueNature'].map((n) => issue.attributes.find((a) => a.name === n));
    expect(attrs.map((a) => a?.displayName)).toEqual(['Change Category', 'External Input ID', 'Input Milestone', 'Issue Nature']);
    expect(attrs.map((a) => a?.field)).toEqual(['TODO_VERIFY:Change_CategoryCCMAttr', 'TODO_VERIFY:External_Input_IDCCMAttr', 'TODO_VERIFY:Input_MilestoneCCMAttr', 'TODO_VERIFY:Issue_NatureCCMAttr']);
    expect(attrs.map((a) => a?.dataType)).toEqual(['string', 'string', 'enum', 'string']);
  });

  it('Change Actions carry Engineering Sub Issue: six attributes, hours as numbers', () => {
    const ca = conceptOf('ChangeAction');
    const names = ['estimatedHours', 'notificationCard', 'spentHours', 'subIssueStatus', 'subIssueType', 'subcontractor'];
    const attrs = names.map((n) => ca.attributes.find((a) => a.name === n));
    expect(attrs.map((a) => a?.displayName)).toEqual(['Estimated hours', 'Notification Card', 'Spent hours', 'Sub Issue Status', 'Sub Issue Type', 'Subcontractor']);
    expect(attrs.map((a) => a?.field)).toEqual(['Estimated_hoursCCMAttr', 'Notification_CardCCMAttr', 'Spent_hoursCCMAttr', 'Sub_Issue_StatusCCMAttr', 'Sub_Issue_TypeCCMAttr', 'SubcontractorCCMAttr'].map((f) => `TODO_VERIFY:${f}`));
    expect(attrs.map((a) => a?.dataType)).toEqual(['number', 'string', 'number', 'string', 'string', 'string']);
  });

  it('Input Milestone is the former Milestone Review: same internal name, so saved reports keep working', () => {
    expect(conceptOf('Issue').attributes.filter((a) => /milestone/i.test(a.name)).map((a) => a.name)).toEqual(['milestoneReview']);
  });
});

describe('the values as widget settings (3DDashboard preferences)', () => {
  const settings = valueSettings();

  it('one setting per value, labelled, with the file value as default', () => {
    expect(settings).toHaveLength(1 + Object.keys(platformValues.paths).length + Object.keys(platformValues.fields).length);
    expect(settings[0]).toEqual({ name: 'spaceUrl', label: '3DSpace address', defaultValue: 'TODO_VERIFY' });
    expect(settings).toContainEqual({ name: 'path_issueSearch', label: 'Path: find Issues', defaultValue: 'TODO_VERIFY/resources/v1/modeler/dsiss/issue/search' });
    expect(settings).toContainEqual({ name: 'attr_ChangeAction_spentHours', label: 'Change Action attribute: Spent hours', defaultValue: 'TODO_VERIFY:Spent_hoursCCMAttr' });
    expect(new Set(settings.map((x) => x.name)).size).toBe(settings.length);
    for (const x of settings) expect(x.name).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
  });

  it('reads the settings; an empty, missing or multi-line one keeps its (locked) default', () => {
    const prefs: Record<string, unknown> = {
      spaceUrl: ' https://platform.test/3dspace ',
      path_issueSearch: 'resources/v1/modeler/dsiss/issue/search',
      path_issueRead: '',
      path_changeActionRead: 'a\nb',
      attr_Issue_changeCategory: 'Change_CategoryCCMAttr',
      attr_Item_mass: 42,
    };
    const v = valuesFromSettings((n) => prefs[n]);
    expect(v.spaceUrl).toBe('https://platform.test/3dspace');
    expect(v.paths.issueSearch).toBe('resources/v1/modeler/dsiss/issue/search');
    expect(v.paths.issueRead).toBe(platformValues.paths.issueRead);
    expect(v.paths.changeActionRead).toBe(platformValues.paths.changeActionRead);
    expect(v.fields['Issue.changeCategory']).toBe('Change_CategoryCCMAttr');
    expect(v.fields['Item.mass']).toBe('TODO_VERIFY:mass');
    expect(Object.isFrozen(v.paths)).toBe(true);
  });

  it('with no settings at all, the values are the defaults: locked', () => {
    expect(valuesFromSettings(() => undefined)).toEqual(platformValues);
  });
});

describe('applying the widget settings at start', () => {
  /** Fresh modules, so the values are applied on a clean slate. */
  async function fresh() {
    vi.resetModules();
    const values = await import('../../src/api/platform-values');
    const gateway = await import('../../src/api/gateway');
    const builders = await import('../../src/api/builders/endpoints');
    const model = await import('../../src/api/platform-model');
    return { values, gateway, builders, model };
  }
  const verified = (all: boolean): Record<string, string> => ({
    spaceUrl: 'https://platform.test/3dspace',
    ...Object.fromEntries(Object.entries(platformValues.paths).filter(([k]) => all || k !== 'contextRead').map(([k, p]) => [`path_${k}`, p.replace('TODO_VERIFY/', '')])),
    attr_Issue_changeCategory: 'Change_CategoryCCMAttr',
  });

  it('builders, gateway and model use the applied values; the lock opens only when every path is filled in', async () => {
    const { values, gateway, builders, model } = await fresh();
    const partial = verified(false);
    values.usePlatformValues(values.valuesFromSettings((n) => partial[n]));
    expect(builders.endpoint('issueSearch').path).toBe('resources/v1/modeler/dsiss/issue/search');
    expect(gateway.activeEndpointConfig().endpoints.issueSearch?.path).toBe('resources/v1/modeler/dsiss/issue/search');
    expect(gateway.activePlatformConfig().services).toEqual({ '3dspace': 'https://platform.test/3dspace' });
    expect(model.conceptOf('Issue').attributes.find((a) => a.name === 'changeCategory')?.field).toBe('Change_CategoryCCMAttr');
    expect(gateway.liveProblems(true)).toEqual(['endpoint "contextRead": path not verified yet (TODO_VERIFY)']);
    // The repository defaults are untouched (Node.js passport login, tests).
    expect(gateway.endpointConfig.endpoints.issueSearch?.path).toBe('TODO_VERIFY/resources/v1/modeler/dsiss/issue/search');
    expect(gateway.platformConfig.services).toEqual({ '3dspace': 'TODO_VERIFY' });
  });

  it('every path and the address filled in: no problem left (the widget still needs its switch and a security context)', async () => {
    const { values, gateway } = await fresh();
    const all = verified(true);
    values.usePlatformValues(values.valuesFromSettings((n) => all[n]));
    expect(gateway.liveProblems(true)).toEqual([]);
    expect(gateway.liveProblems(false)).toEqual(['The live connection is switched off ("liveTransportEnabled": false in config/app.json)']);
  });

  it('applies once only, and an unsafe path stops the gateway (fails closed)', async () => {
    const { values, gateway } = await fresh();
    values.usePlatformValues(values.valuesFromSettings((n) => (n === 'path_issueRead' ? '../admin/{id}' : undefined)));
    expect(() => values.usePlatformValues(values.defaultPlatformValues)).toThrow(/already applied/);
    expect(() => gateway.activeEndpointConfig()).toThrow(/issueRead/);
    expect(() => gateway.createGateway({ asOf: '2026-01-01' })).toThrow(/issueRead/);
  });

  it('a 3DSpace address that is not https keeps it locked', async () => {
    const { values, gateway } = await fresh();
    const all: Record<string, string> = { ...verified(true), spaceUrl: 'http://platform.test/3dspace' };
    values.usePlatformValues(values.valuesFromSettings((n) => all[n]));
    expect(gateway.liveProblems(true)).toEqual(['service "3dspace": must use https']);
  });
});
