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
    // Everyday users see only their reports; the rest is behind "Show technical details".
    expect(wrapper.find('[data-testid="tab-datasets"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="inspector"]').exists()).toBe(false);
    await wrapper.get('[data-testid="show-technical"]').setValue(true);
    await wrapper.get('[data-testid="tab-datasets"]').trigger('click');
    expect(wrapper.get('[data-testid="ds-concept"]').text()).toContain('Change Action');
    await wrapper.get('[data-testid="tab-explore"]').trigger('click');
    expect(wrapper.get('[data-testid="concept"]').text()).toContain('Change Action');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(Number(wrapper.get('[data-testid="total"]').text())).toBe(300);
    // 4 search pages of 100 (the 4th is empty: the search returns no total) + one read per Issue.
    expect(wrapper.findAll('[data-testid="call"]')).toHaveLength(4 + 300);
  });
});
