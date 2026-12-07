import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createGateway } from '../../src/api/gateway';
import App from '../../src/ui/App.vue';

describe('App', () => {
  it('loads the schema through the gateway and runs a query', async () => {
    const wrapper = mount(App, { props: { gateway: createGateway({ asOf: '2026-12-01' }), mode: 'offline' } });
    expect(wrapper.get('[data-testid="title"]').text()).toBe('Insight Widget');
    await flushPromises();
    expect(wrapper.get('[data-testid="new-board"]').text()).toBe('New board');
    await wrapper.get('[data-testid="tab-datasets"]').trigger('click');
    expect(wrapper.get('[data-testid="ds-concept"]').text()).toContain('Change Action');
    await wrapper.get('[data-testid="tab-explore"]').trigger('click');
    expect(wrapper.get('[data-testid="concept"]').text()).toContain('Change Action');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(Number(wrapper.get('[data-testid="total"]').text())).toBe(300);
    // schema GET + 3 search pages of 100
    expect(wrapper.findAll('[data-testid="call"]')).toHaveLength(4);
  });
});
