<script setup lang="ts">
/**
 * Query panel part: the search result as a table (first 500 rows); a click selects a row.
 */
import { computed } from 'vue';
import type { AttributeDef, PlatformObject } from '../api/types';
import type { SearchResult } from '../engine';
import { formatValue } from './format';

const props = defineProps<{ columns: readonly AttributeDef[]; result: SearchResult; selectedId?: string }>();
defineEmits<{ select: [row: PlatformObject] }>();

const MAX_RENDERED = 500;
const visible = computed(() => props.result.rows.slice(0, MAX_RENDERED));
</script>

<template>
  <section
    class="results"
    aria-label="Results"
  >
    <p
      class="summary"
      data-testid="summary"
    >
      <strong data-testid="row-count">{{ result.rows.length }}</strong> of
      <strong data-testid="total">{{ result.total }}</strong> matching objects
      ({{ result.loaded }} read; search in {{ result.pages }} {{ result.pages === 1 ? 'page' : 'pages' }})
      <span
        v-if="result.truncated"
        class="warn"
      >· stopped at the row limit</span>
      <span v-if="result.rows.length > MAX_RENDERED">· showing the first {{ MAX_RENDERED }}</span>
    </p>
    <div class="scroll">
      <table data-testid="results">
        <thead>
          <tr>
            <th
              v-for="c in columns"
              :key="c.name"
              :class="{ num: c.dataType === 'number' }"
            >
              {{ c.displayName }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in visible"
            :key="row.id"
            :class="{ sel: row.id === selectedId }"
            tabindex="0"
            @click="$emit('select', row)"
            @keydown.enter="$emit('select', row)"
          >
            <td
              v-for="c in columns"
              :key="c.name"
              :class="{ num: c.dataType === 'number' }"
              :data-col="c.name"
            >
              {{ formatValue(row.attributes[c.name]) }}
            </td>
          </tr>
          <tr v-if="visible.length === 0">
            <td
              :colspan="columns.length || 1"
              class="empty"
            >
              No objects match these filters.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
