// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildExpandRequests, buildObjectRequest, buildSchemaRequests, buildSearchRequests } from '../../src/api/builders';
import type { ApiRequest } from '../../src/api/types';
import { makeGateway } from './helpers';

/** Every request the builders can produce must pass the gate unchanged (and nothing else is needed). */
describe('builders only produce requests the read-only gateway allows', () => {
  const { gateway } = makeGateway();
  const requests: [string, ApiRequest][] = [
    ...buildSchemaRequests().map((r): [string, ApiRequest] => ['schema', r]),
    ...buildSearchRequests({ concept: 'Issue', select: [] }, { page: 1 }).map((r): [string, ApiRequest] => ['search', r]),
    ...buildSearchRequests(
      {
        concept: 'ChangeAction',
        select: ['name', 'state'],
        filter: { combine: 'or', items: [{ attribute: 'state', op: 'in', value: ['Draft', 'In Work'] }, { attribute: 'dueDate', op: 'isEmpty' }] },
        orderBy: { attribute: 'created', direction: 'asc' },
      },
      { page: 50, pageSize: 1000 },
    ).map((r): [string, ApiRequest] => ['search, all options', r]),
    ['object', buildObjectRequest('Item', '0123456789ABCDEF0123456789ABCDEF', ['name'])],
    ...buildExpandRequests('ChangeAction', ['ABC', 'DEF'], 'affectedItem', { direction: 'out', select: ['name'] }).map(
      (r): [string, ApiRequest] => ['expand out', r],
    ),
    ...buildExpandRequests('ChangeAction', ['ABC'], 'resolvedBy', { direction: 'in' }).map((r): [string, ApiRequest] => ['expand in', r]),
  ];

  it.each(requests)('%s', (_label, request) => {
    const decision = gateway.check(request);
    expect(decision).toMatchObject({ allowed: true });
  });

  it('a value that would change the path structure is rejected, not encoded around', () => {
    // fillPath encodes '/', and the gateway refuses encoded slashes, so ids cannot escape their segment.
    const [req] = buildExpandRequests('Issue', ['../admin'], 'resolvedBy');
    expect(gateway.check(req as ApiRequest)).toMatchObject({ allowed: false });
  });
});
