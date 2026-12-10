// @vitest-environment node
import { describe, expect, it } from 'vitest';
import raw from '../../config/endpoints.json';
import { EndpointConfigError, endpointConfig, parseEndpointConfig } from '../../src/api/gateway';

const withEndpoint = (ep: unknown) => ({ schemaVersion: 1, endpoints: { x: ep } });

describe('config/endpoints.json', () => {
  it('parses and keeps paths as TODO_VERIFY placeholders (CLAUDE.md rule 6)', () => {
    expect(Object.keys(endpointConfig.endpoints).sort()).toEqual(['classification', 'search', 'typeInfo']);
    for (const ep of Object.values(raw.endpoints)) expect(ep.path.startsWith('TODO_VERIFY/')).toBe(true);
  });

  it('data comes from the search index: besides the schema, the only database read is the classification read', () => {
    const database = Object.entries(endpointConfig.endpoints).filter(([, e]) => e.service !== '3dsearch').map(([k]) => k).sort();
    expect(database).toEqual(['classification', 'typeInfo']);
    expect(endpointConfig.endpoints.classification).toMatchObject({ method: 'GET' });
  });

  it('only search is a POST, and it is flagged readOnly', () => {
    const posts = Object.entries(endpointConfig.endpoints).filter(([, e]) => e.method === 'POST');
    expect(posts).toEqual([['search', expect.objectContaining({ readOnly: true })]]);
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
    expect(Object.isFrozen(endpointConfig.endpoints.search)).toBe(true);
  });
});
