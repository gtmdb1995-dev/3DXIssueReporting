<script setup lang="ts">
/**
 * Dataset editor part: calculated fields (a name and a formula).
 */
import { toFieldId, type FieldInfo } from '../../engine';
import type { EditableDataset } from './editable';
import FormulaInput from './FormulaInput.vue';

const props = defineProps<{ fields: readonly FieldInfo[] }>();
const ds = defineModel<EditableDataset>('dataset', { required: true });

/** A calculated field may use the fields before it (attributes, related, earlier calculated). */
function fieldsBefore(i: number): readonly FieldInfo[] {
  const later = new Set(ds.value.calculated.slice(i).map((c) => c.id));
  return props.fields.filter((f) => !later.has(f.id));
}

function add() {
  let n = ds.value.calculated.length + 1;
  while (ds.value.calculated.some((c) => c.id === `field${n}`)) n++;
  ds.value.calculated.push({ id: `field${n}`, label: `Field ${n}`, formula: '' });
}
function rename(i: number) {
  const c = ds.value.calculated[i];
  if (c) c.id = toFieldId(c.label) || c.id;
}
</script>

<template>
  <div class="editor-list">
    <p
      v-if="ds.calculated.length === 0"
      class="muted small"
    >
      Compute new values per row, e.g. <code>today() - created</code> for days open, or
      <code>dueDate &lt; today()</code> for overdue.
    </p>
    <div
      v-for="(c, i) in ds.calculated"
      :key="i"
      class="card"
      data-testid="calculated-field"
    >
      <div class="grid2">
        <label>Name
          <input
            v-model="c.label"
            type="text"
            aria-label="Calculated field name"
            @change="rename(i)"
          >
        </label>
        <span class="small muted">In formulas: <code>{{ c.id }}</code></span>
      </div>
      <FormulaInput
        v-model="c.formula"
        :fields="fieldsBefore(i)"
        label="Formula"
        placeholder="e.g. today() - created"
        testid="formula"
      />
      <button
        type="button"
        class="link"
        @click="ds.calculated.splice(i, 1)"
      >
        Remove
      </button>
    </div>
    <button
      type="button"
      class="secondary"
      data-testid="add-calculated"
      @click="add"
    >
      Add calculated field
    </button>
  </div>
</template>
