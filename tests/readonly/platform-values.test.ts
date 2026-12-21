// @vitest-environment node
// config/platform-values.json: the one file with every value to verify on our platform. The
// repository copy keeps everything unverified, a mistake in it stops the app, and the lock holds.
import { describe, expect, it } from 'vitest';
import rawEndpoints from '../../config/endpoints.json';
import raw from '../../config/platform-values.json';
import { liveProblems, platformConfig } from '../../src/api/gateway';
import { CONCEPTS, classLabel, conceptOf } from '../../src/api/platform-model';
import { parsePlatformValues, platformValues, PlatformValuesError, verifiedField, withPaths } from '../../src/api/platform-values';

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
