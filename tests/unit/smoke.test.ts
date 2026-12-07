import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import App from '../../src/ui/App.vue';

describe('App (M0 scaffold)', () => {
  it('renders Hello', () => {
    const wrapper = mount(App);
    expect(wrapper.get('[data-testid="hello"]').text()).toBe('Hello');
  });
});
