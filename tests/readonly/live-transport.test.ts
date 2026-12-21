import { describe, expect, it, vi } from 'vitest';
import { createLiveGateway, endpointConfig, liveProblems, LiveDisabledError, platformConfig, ReadOnlyGateway, securityContextHeader } from '../../src/api/gateway';
import { createWafDataTransport, LiveTransportError, unverified, urlOf, type WafData, type WafRequestOptions } from '../../src/api/transports/wafdata';
import { loadWafData } from '../../src/api/transports/wafdata/load';
import { baseUrlProblem, parsePlatformConfig, type PlatformConfig } from '../../src/api/transports/wafdata/platform-config';
import type { ApprovedRequest, EndpointConfig } from '../../src/api/types';

/**
 * The live transport (WAFData), tested with a fake WAFData. The host and paths here are test
 * values, not platform endpoints (CLAUDE.md rule 6).
 */
const verifiedEndpoints: EndpointConfig = {
  schemaVersion: 1,
  endpoints: {
    search: { service: '3dsearch', method: 'POST', path: 'test/search', readOnly: true },
    object: { service: '3dspace', method: 'GET', path: 'test/{type}/{id}' },
    expand: { service: '3dspace', method: 'GET', path: 'test/{type}/{id}/{relationship}' },
    typeInfo: { service: '3dspace', method: 'GET', path: 'test/types' },
    write: { service: '3dspace', method: 'POST', path: 'test/write' },
  },
};
const verifiedPlatform: PlatformConfig = {
  ...platformConfig,
  services: { '3dspace': 'https://platform.test/space', '3dsearch': 'https://platform.test/search-svc/' },
  requestTimeoutMs: 5000,
};

type Reply = { kind: 'complete'; body: unknown } | { kind: 'failure'; error: unknown } | { kind: 'timeout' } | { kind: 'twice' };
function fakeWaf(reply: Reply = { kind: 'complete', body: { items: [] } }) {
  const calls: { url: string; options: WafRequestOptions }[] = [];
  const waf: WafData = {
    authenticatedRequest(url, options) {
      calls.push({ url, options });
      if (reply.kind === 'complete') options.onComplete(reply.body);
      else if (reply.kind === 'failure') options.onFailure(reply.error);
      else if (reply.kind === 'timeout') options.onTimeout();
      else {
        options.onComplete({ first: true });
        options.onFailure(new Error('late'));
      }
    },
  };
  return { waf, calls };
}
const liveGateway = (reply?: Reply) => {
  const { waf, calls } = fakeWaf(reply);
  const transport = createWafDataTransport({ waf, platform: verifiedPlatform, endpoints: verifiedEndpoints });
  return { gateway: new ReadOnlyGateway({ config: verifiedEndpoints, transport }), transport, calls };
};
const forged = (over: Partial<ApprovedRequest>) =>
  ({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'x', endpoint: 'typeInfo', params: {}, requestId: 1, ...over }) as unknown as ApprovedRequest;

describe('live transport: locked until verified', () => {
  it('the repository config is locked: every path and the address TODO_VERIFY (the build allows live; the widget has its own switch)', () => {
    expect(liveProblems(false)).toEqual(['The live connection is switched off ("liveTransportEnabled": false in config/app.json)']);
    const problems = liveProblems();
    expect(problems.join('\n')).toMatch(/endpoint "issueSearch": path not verified/);
    expect(problems.join('\n')).toMatch(/service "3dspace": not verified yet/);
  });

  it('createLiveGateway refuses with the flag off or unverified values, before loading anything', async () => {
    const amdRequire = vi.fn();
    await expect(createLiveGateway({ amdRequire, enabled: false })).rejects.toBeInstanceOf(LiveDisabledError);
    await expect(createLiveGateway({ amdRequire })).rejects.toThrow(/TODO_VERIFY/);
    expect(amdRequire).not.toHaveBeenCalled();
  });

  it('a transport built on unverified config sends nothing', async () => {
    const { waf, calls } = fakeWaf();
    const transport = createWafDataTransport({ waf, platform: platformConfig, endpoints: endpointConfig });
    const gateway = new ReadOnlyGateway({ config: endpointConfig, transport });
    await expect(gateway.send({ method: 'GET', service: '3dspace', path: 'TODO_VERIFY/resources/v1/modeler/dsiss/issue/search', purpose: 'Search' })).rejects.toThrow(/locked/);
    expect(calls).toEqual([]);
  });

  it('a missing service base URL keeps it locked', () => {
    expect(unverified({ ...verifiedPlatform, services: { '3dspace': 'https://platform.test/space' } }, verifiedEndpoints).join()).toMatch(/no base URL for service "3dsearch"/);
  });

  it.each([
    ['TODO_VERIFY', /not verified/],
    ['https://TODO_VERIFY.example/x', /not verified/],
    ['http://platform.test/space', /https/],
    ['https://user:pw@platform.test/space', /user name/],
    ['https://platform.test/space?x=1', /query/],
    ['not a url', /valid URL/],
  ])('refuses base URL %s', (value, re) => {
    expect(baseUrlProblem(value)).toMatch(re);
  });
  it('accepts an https base URL', () => {
    expect(baseUrlProblem('https://platform.test:8443/3dspace')).toBeNull();
  });
});

describe('live transport: what it sends', () => {
  it('search: POST with JSON body to the service base URL, no token', async () => {
    const { gateway, calls } = liveGateway({ kind: 'complete', body: { total: 0, items: [] } });
    const res = await gateway.send({ method: 'POST', service: '3dsearch', path: 'test/search', body: { type: 'Issue', top: 100, skip: 0 }, purpose: 'Search Issue (page 1)' });
    expect(res).toEqual({ status: 200, body: { total: 0, items: [] }, bytes: 22 });
    expect(calls).toHaveLength(1);
    const { url, options } = calls[0] as { url: string; options: WafRequestOptions };
    expect(url).toBe('https://platform.test/search-svc/test/search');
    expect(options).toMatchObject({
      method: 'POST',
      type: 'json',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      data: '{"type":"Issue","top":100,"skip":0}',
      timeout: 5000,
    });
    expect(JSON.stringify(options.headers)).not.toMatch(/csrf|xsrf|token/i);
    expect(gateway.log.all()[0]).toMatchObject({ outcome: 'ok', status: 200 });
  });

  it('expand: GET with the encoded path and query, no body', async () => {
    const { gateway, calls } = liveGateway();
    await gateway.send({ method: 'GET', service: '3dspace', path: 'test/Issue/AB%2012/resolvedBy', query: { direction: 'out', top: 1000, select: 'name,title' }, purpose: 'Expand' });
    expect(calls[0]?.url).toBe('https://platform.test/space/test/Issue/AB%2012/resolvedBy?direction=out&top=1000&select=name%2Ctitle');
    expect(calls[0]?.options.method).toBe('GET');
    expect(calls[0]?.options.data).toBeUndefined();
  });

  it('write methods never reach WAFData: the gateway stops them', async () => {
    const { gateway, calls } = liveGateway();
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      await expect(gateway.send({ method, service: '3dspace', path: 'test/types', purpose: 'x' })).rejects.toThrow();
    }
    await expect(gateway.send({ method: 'POST', service: '3dspace', path: 'test/write', body: {}, purpose: 'x' })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('and the transport refuses them too, if a forged request got past the gateway', async () => {
    const { transport, calls } = liveGateway();
    await expect(transport.send(forged({ method: 'DELETE' as never }))).rejects.toThrow(/does not match|not allowed/);
    await expect(transport.send(forged({ method: 'POST', endpoint: 'write', path: 'test/write' }))).rejects.toThrow(/not allowed/);
    await expect(transport.send(forged({ endpoint: 'nope' }))).rejects.toThrow(/does not match/);
    await expect(transport.send(forged({ path: '../../other/types' }))).rejects.toThrow(/leaves the service/);
    await expect(transport.send(forged({ path: '//evil.test/x' }))).rejects.toThrow(/leaves the service/);
    expect(calls).toEqual([]);
  });

  it('failures and timeouts become errors; a second callback is ignored', async () => {
    await expect(liveGateway({ kind: 'failure', error: new Error('403 Forbidden') }).gateway.send({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'x' })).rejects.toThrow(
      /Platform request failed: 403 Forbidden/,
    );
    await expect(liveGateway({ kind: 'timeout' }).gateway.send({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'x' })).rejects.toThrow(/timed out after 5000 ms/);
    const twice = liveGateway({ kind: 'twice' });
    await expect(twice.gateway.send({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'x' })).resolves.toMatchObject({ body: { first: true } });
  });

  it('urlOf refuses an unverified service', () => {
    expect(() => urlOf(forged({}), platformConfig)).toThrow(LiveTransportError);
  });

  it('createLiveGateway, with flag on and verified config, loads WAFData and sends through the gateway', async () => {
    const { waf, calls } = fakeWaf();
    const amdRequire = vi.fn((mods: string[], onLoad: (...m: unknown[]) => void) => onLoad(waf));
    const gateway = await createLiveGateway({ amdRequire, enabled: true, platform: verifiedPlatform, endpoints: verifiedEndpoints, securityContext: 'Reader.Org Name.Space' });
    await gateway.send({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'Load types' });
    expect(amdRequire.mock.calls[0]?.[0]).toEqual([platformConfig.wafdataModule]);
    expect(calls[0]?.url).toBe('https://platform.test/space/test/types');
    // Every call carries the user's security context, "ctx::" prefixed and URL-encoded.
    expect(calls[0]?.options.headers).toMatchObject({ SecurityContext: 'ctx%3A%3AReader.Org%20Name.Space' });
    expect(gateway.log.all()[0]).toMatchObject({ outcome: 'ok' });
  });

  it('createLiveGateway refuses without a security context, before loading anything', async () => {
    const amdRequire = vi.fn();
    await expect(createLiveGateway({ amdRequire, enabled: true, platform: verifiedPlatform, endpoints: verifiedEndpoints })).rejects.toThrow(/security context/);
    expect(amdRequire).not.toHaveBeenCalled();
  });

  it.each([
    ['Reader.Org.Space', 'ctx%3A%3AReader.Org.Space'],
    ['ctx::Reader.Org.Space', 'ctx%3A%3AReader.Org.Space'],
    [' VPLMProjectLeader.Company Name.Common Space ', 'ctx%3A%3AVPLMProjectLeader.Company%20Name.Common%20Space'],
  ])('security context %j is sent as %s', (value, header) => {
    expect(securityContextHeader(value)).toBe(header);
  });

  it.each(['', 'Reader', 'Reader.Org', 'a.b.c.d', 'ctx::'])('refuses security context %j', (value) => {
    expect(() => securityContextHeader(value)).toThrow(LiveDisabledError);
  });

  it('keeps "dseng:EngItem" inside the service URL', () => {
    const req = forged({ path: 'resources/v1/modeler/dseng/dseng:EngItem/AB12', query: { $fields: 'x' } });
    expect(urlOf(req, verifiedPlatform)).toBe('https://platform.test/space/resources/v1/modeler/dseng/dseng:EngItem/AB12?%24fields=x');
  });

  it('a 3DSpace error body ({ errorCode, errorMessage }) is part of the error text', async () => {
    const failing: WafData = {
      authenticatedRequest: (_url, options) => {
        options.onFailure(new Error('NetworkError: return ResponseCode with value "401"'), { errorCode: 'NoContext', errorMessage: 'missing security context' });
      },
    };
    const transport = createWafDataTransport({ waf: failing, platform: verifiedPlatform, endpoints: verifiedEndpoints });
    const gateway = new ReadOnlyGateway({ config: verifiedEndpoints, transport });
    await expect(gateway.send({ method: 'GET', service: '3dspace', path: 'test/types', purpose: 'x' })).rejects.toThrow(/401.*NoContext: missing security context/);
  });
});

describe('loading WAFData', () => {
  it('needs the dashboard module loader', async () => {
    await expect(loadWafData(undefined, 'X')).rejects.toThrow(/inside 3DDashboard/);
  });
  it('refuses a module without authenticatedRequest, and reports load errors', async () => {
    await expect(loadWafData((_m, onLoad) => onLoad({}), 'X')).rejects.toThrow(/no authenticatedRequest/);
    await expect(loadWafData((_m, _ok, onError) => onError?.('404'), 'X')).rejects.toThrow(/Could not load X: 404/);
  });
});

describe('config/platform.json', () => {
  it('parses the repository file', () => {
    expect(platformConfig.services).toEqual({ '3dspace': 'TODO_VERIFY' });
  });
  it.each([
    [{ schemaVersion: 2 }, /schemaVersion/],
    [{ ...platformConfig, schemaVersion: 1, wafdataModule: 'a b' }, /wafdataModule/],
    [{ ...platformConfig, schemaVersion: 1, services: { x: 1 } }, /services/],
    [{ ...platformConfig, schemaVersion: 1, requestTimeoutMs: 1 }, /requestTimeoutMs/],
    [{ ...platformConfig, schemaVersion: 1, preferences: {} }, /maxBytes/],
  ])('refuses %j', (raw, re) => {
    expect(() => parsePlatformConfig(raw)).toThrow(re);
  });
});
