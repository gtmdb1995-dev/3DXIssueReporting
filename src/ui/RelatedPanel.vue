<!--
  DEVELOPER NOTE – "related objects" side panel
  Shows the objects linked to one object, per relationship, read through the index.
-->
<script setup lang="ts">
import { ref, watch } from 'vue';
import type { PlatformObject, SchemaResponse } from '../api/types';
import { followViaIndex, isIndexed, relationshipsOf, type Reader, type RelationshipView } from '../engine';
import { formatValue } from './format';

const props = defineProps<{ gateway: Reader; schema: SchemaResponse; object: PlatformObject }>();
defineEmits<{ close: [] }>();

interface Group {
  view: RelationshipView;
  items: readonly PlatformObject[];
  error?: string;
}

const groups = ref<Group[]>([]);
const loading = ref(false);

function summaryFields(concept: string): string[] {
  const names = props.schema.concepts.find((c) => c.name === concept)?.attributes.filter(isIndexed).map((a) => a.name) ?? [];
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
          // Through the index: one search per relationship ("objects linked to this one").
          const found = await followViaIndex(props.gateway, props.schema, [props.object.id], view.relationship.name, view.direction, summaryFields(view.target));
          return { view, items: found.get(props.object.id) ?? [] };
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
