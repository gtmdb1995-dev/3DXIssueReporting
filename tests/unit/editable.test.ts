import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';
import { fromGroup, toGroup } from '../../src/ui/datasets/editable';

describe('fromGroup', () => {
  it('returns plain data the gateway can snapshot, even from a reactive editor state', () => {
    const group = reactive(toGroup({ attribute: 'state', op: 'neq', value: 'Closed' }));
    const out = fromGroup(group);
    expect(out).toEqual({ attribute: 'state', op: 'neq', value: 'Closed' });
    expect(() => structuredClone(out)).not.toThrow();
  });

  it('drops empty groups and unwraps single items', () => {
    expect(fromGroup({ combine: 'and', items: [] })).toBeUndefined();
    const nested = fromGroup({ combine: 'or', items: [{ combine: 'and', items: [] }, { attribute: 'a', op: 'eq', value: 1 }] });
    expect(nested).toEqual({ attribute: 'a', op: 'eq', value: 1 });
  });
});
