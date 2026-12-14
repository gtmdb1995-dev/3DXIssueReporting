<script setup lang="ts">
/**
 * Row panel: one object with its related objects, read on demand through the gateway.
 */
import { ref, watch } from 'vue';
import type { ReadOnlyGateway } from '../api/gateway';
import type { PlatformObject, SchemaResponse } from '../api/types';
import { expandOne, PlatformReader, relationshipsOf, type RelationshipView } from '../engine';
import { formatValue } from './format';

const props = defineProps<{ gateway: ReadOnlyGateway; schema: SchemaResponse; object: PlatformObject }>();
defineEmits<{ close: [] }>();

interface Group {
  view: RelationshipView;
  items: readonly PlatformObject[];
  error?: string;
}

const groups = ref<Group[]>([]);
const loading = ref(false);
/**
 * One reader while the panel is open: objects read for one row are not read again for the next,
 * and the costly reverse lookups ("from Issue") are built once, not on every click.
 */
const reader = new PlatformReader(props.gateway);

function summaryFields(concept: string): string[] {
  const names = props.schema.concepts.find((c) => c.name === concept)?.attributes.map((a) => a.name) ?? [];
  return ['name', 'title', 'revision', 'state'].filter((n) => names.includes(n));
}

watch(
  () => props.object.id,
  async () => {
    loading.value = true;
    const views = relationshipsOf(props.schema, props.object.type);
    groups.value = await Promise.all(
      views.map(async (view): Promise<Group> => {
        try {
          const items = await expandOne(
            props.gateway,
            props.object.type,
            props.object.id,
            view.relationship.name,
            view.direction,
            summaryFields(view.target),
            reader,
          );
          return { view, items };
        } catch (err) {
          return { view, items: [], error: String(err) };
        }
      }),
    );
    loading.value = false;
  },
  { immediate: true },
);
</script>

<template>
  <aside
    class="related"
    aria-label="Related objects"
    data-testid="related"
  >
    <header>
      <h2>{{ formatValue(object.attributes.name) || object.id }}</h2>
      <button
        type="button"
        class="link"
        @click="$emit('close')"
      >
        Close
      </button>
    </header>
    <p
      v-if="object.attributes.title"
      class="muted"
    >
      {{ object.attributes.title }}
    </p>
    <p v-if="loading">
      Loading related objects…
    </p>
    <section
      v-for="g in groups"
      :key="g.view.relationship.name + g.view.direction"
    >
      <h3>{{ g.view.label }} <span class="count">{{ g.items.length }}</span></h3>
      <p
        v-if="g.error"
        class="warn"
      >
        {{ g.error }}
      </p>
      <ul v-else-if="g.items.length">
        <li
          v-for="item in g.items"
          :key="item.id"
        >
          <strong>{{ formatValue(item.attributes.name) }}</strong>
          <span v-if="item.attributes.revision"> rev {{ item.attributes.revision }}</span>
          <span v-if="item.attributes.state"> · {{ item.attributes.state }}</span>
          <br>
          <span class="muted">{{ formatValue(item.attributes.title) }}</span>
        </li>
      </ul>
      <p
        v-else
        class="muted"
      >
        None
      </p>
    </section>
  </aside>
</template>
