<script setup lang="ts">
/**
 * Dataset editor part: the first rows of a dataset's result.
 */
import { computed } from 'vue';
import type { ResultTable } from '../../engine';
import { formatValue } from '../format';

const props = defineProps<{ table: ResultTable }>();
const MAX = 500;
const rows = computed(() => props.table.rows.slice(0, MAX));
const num = (t: string) => t === 'number';
</script>

<template>
  <div class="scroll preview">
    <table data-testid="preview">
      <thead>
        <tr>
          <th
            v-for="c in table.columns"
            :key="c.id"
            :class="{ num: num(c.dataType) }"
          >
            {{ c.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(r, i) in rows"
          :key="i"
        >
          <td
            v-for="(v, j) in r"
            :key="j"
            :class="{ num: num(table.columns[j]?.dataType ?? ''), key: table.columns[j]?.role === 'group' }"
          >
            {{ v === null && table.columns[j]?.role === 'group' ? '(empty)' : formatValue(v) }}
          </td>
        </tr>
        <tr v-if="rows.length === 0">
          <td
            :colspan="table.columns.length || 1"
            class="empty"
          >
            No rows.
          </td>
        </tr>
      </tbody>
    </table>
    <p
      v-if="table.rows.length > MAX"
      class="small muted"
    >
      Showing the first {{ MAX }} of {{ table.rows.length }} rows.
    </p>
  </div>
</template>
