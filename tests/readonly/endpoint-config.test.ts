// @vitest-environment node
import { describe, expect, it } from 'vitest';
import raw from '../../config/endpoints.json';
import values from '../../config/platform-values.json';
import { EndpointConfigError, endpointConfig, parseEndpointConfig } from '../../src/api/gateway';

const withEndpoint = (ep: unknown) => ({ schemaVersion: 1, endpoints: { x: ep } });

describe('config/endpoints.json with the paths of config/platform-values.json', () => {
  it('parses and keeps paths unverified behind the TODO_VERIFY prefix (CLAUDE.md rule 6)', () => {
    expect(Object.keys(endpointConfig.endpoints).sort()).toEqual([
      'changeActionRead',
      'changeActionSearch',
      'contextRead',
      'contextSearch',
      'engItemRead',
      'engItemSearch',
      'issueRead',
      'issueSearch',
    ]);
    for (const ep of Object.values(endpointConfig.endpoints)) expect(ep.path.startsWith('TODO_VERIFY/')).toBe(true);
  });

  it('keeps no path in config/endpoints.json: the paths are only in config/platform-values.json', () => {
    for (const ep of Object.values(raw.endpoints)) expect(ep).not.toHaveProperty('path');
    expect(Object.keys(values.endpoints).filter((k) => !k.startsWith('_')).sort()).toEqual(Object.keys(raw.endpoints).sort());
  });

  it('holds the documented R2026x 3DSpace paths behind the prefix', () => {
    const path = (k: keyof typeof raw.endpoints) => (endpointConfig.endpoints[k]?.path ?? '').replace('TODO_VERIFY/', '');
    expect(path('issueSearch')).toBe('resources/v1/modeler/dsiss/issue/search');
    expect(path('issueRead')).toBe('resources/v1/modeler/dsiss/issue/{id}');
    expect(path('changeActionSearch')).toBe('resources/v1/modeler/dslc/changeaction/search');
    expect(path('changeActionRead')).toBe('resources/v1/modeler/dslc/changeaction/{id}');
    expect(path('engItemSearch')).toBe('resources/v1/modeler/dseng/dseng:EngItem/search');
    expect(path('engItemRead')).toBe('resources/v1/modeler/dseng/dseng:EngItem/{id}');
  });

  it('every endpoint is a GET on 3DSpace: the widget needs no POST', () => {
    for (const ep of Object.values(endpointConfig.endpoints)) expect(ep).toMatchObject({ method: 'GET', service: '3dspace' });
  });

  it('refuses a ":" in the first path segment (it would read as a URL scheme)', () => {
    expect(() => parseEndpointConfig(withEndpoint({ service: '3dspace', method: 'GET', path: 'dseng:EngItem/{id}' }))).toThrow(/first path segment/);
    expect(() => parseEndpointConfig(withEndpoint({ service: '3dspace', method: 'GET', path: 'a/dseng:EngItem/{id}' }))).not.toThrow();
  });

  it.each(['PUT', 'PATCH', 'DELETE', 'HEAD', 'get'])('refuses an endpoint with method %s', (method) => {
    expect(() => parseEndpointConfig(withEndpoint({ service: '3dspace', method, path: 'a/b' }))).toThrow(
      EndpointConfigError,
    );
  });

  it('refuses POST without "readOnly": true', () => {
    expect(() => parseEndpointConfig(withEndpoint({ service: '3dsearch', method: 'POST', path: 'a' }))).toThrow(
      /readOnly/,
    );
    expect(() =>
      parseEndpointConfig(withEndpoint({ service: '3dsearch', method: 'POST', path: 'a', readOnly: 'true' })),
    ).toThrow(/boolean/);
  });

  it.each(['/abs', 'a/../b', 'a//b', 'https://host/x', 'a/{b c}', 'a/b?x=1', 'a\\b', '.'])(
    'refuses unsafe path template %s',
    (path) => {
      expect(() => parseEndpointConfig(withEndpoint({ service: '3dspace', method: 'GET', path }))).toThrow(
        EndpointConfigError,
      );
    },
  );

  it('refuses a wrong schemaVersion or shape', () => {
    expect(() => parseEndpointConfig({ schemaVersion: 2, endpoints: {} })).toThrow();
    expect(() => parseEndpointConfig(null)).toThrow();
    expect(() => parseEndpointConfig({ schemaVersion: 1, endpoints: [] })).toThrow();
  });

  it('returns a frozen config', () => {
    expect(Object.isFrozen(endpointConfig.endpoints)).toBe(true);
    expect(Object.isFrozen(endpointConfig.endpoints.issueSearch)).toBe(true);
  });
});
