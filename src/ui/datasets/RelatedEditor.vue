<!--
  DEVELOPER NOTE – adds related fields to a dataset
  (e.g. "the state of the Change Action that resolves this Issue").
-->
<script setup lang="ts">
import type { Direction, SchemaResponse } from '../../api/types';
import { relationshipsOf, targetOf, toFieldId, type RelatedOutput } from '../../engine';
import type { EditableDataset } from './editable';

const props = defineProps<{ schema: SchemaResponse }>();
const ds = defineModel<EditableDataset>('dataset', { required: true });

const OUTPUTS: { value: RelatedOutput; label: string }[] = [
  { value: 'count', label: 'number of' },
  { value: 'exists', label: 'has any (yes/no)' },
  { value: 'first', label: 'value of (first)' },
  { value: 'list', label: 'all values of' },
];

const key = (rel: string, dir: Direction) => `${rel}|${dir}`;
const parse = (k: string) => {
  const [relationship, direction] = k.split('|') as [string, Direction];
  return { relationship, direction };
};
const optionsFrom = (concept: string) => relationshipsOf(props.schema, concept);
const conceptLabel = (name: string) => props.schema.concepts.find((c) => c.name === name)?.displayName ?? name;
function endOf(i: number, steps: number): string {
  const t = targetOf(props.schema, ds.value.concept, (ds.value.related[i]?.path ?? []).slice(0, steps));
  return typeof t === 'string' ? t : '';
}
function attributesAt(i: number) {
  const target = endOf(i, ds.value.related[i]?.path.length ?? 0);
  return props.schema.concepts.find((c) => c.name === target)?.attributes ?? [];
}

function add() {
  const first = optionsFrom(ds.value.concept)[0];
  if (!first) return;
  const label = `${first.label} count`;
  let id = toFieldId(label);
  while (ds.value.related.some((r) => r.id === id) || ds.value.calculated.some((c) => c.id === id)) id += '2';
  ds.value.related.push({ id, label, path: [{ relationship: first.relationship.name, direction: first.direction }], output: 'count' });
}
function setStep(i: number, s: number, value: string) {
  const r = ds.value.related[i];
  if (!r) return;
  if (value === '') {
    r.path.splice(s);
    return;
  }
  r.path.splice(s, r.path.length - s, parse(value));
  if (r.attribute && !attributesAt(i).some((a) => a.name === r.attribute)) delete r.attribute;
}
function setOutput(i: number, value: RelatedOutput) {
  const r = ds.value.related[i];
  if (!r) return;
  r.output = value;
  if ((value === 'first' || value === 'list') && !r.attribute) r.attribute = attributesAt(i)[0]?.name ?? 'name';
  if (value === 'count' || value === 'exists') delete r.attribute;
}
</script>

<template>
  <div class="editor-list">
    <p
      v-if="ds.related.length === 0"
      class="muted small"
    >
      Take values from linked objects, e.g. the number of Change Actions resolving an Issue, or the state of that Change Action.
    </p>
    <div
      v-for="(r, i) in ds.related"
      :key="i"
      class="card"
      data-testid="related-field"
    >
      <div class="grid2">
        <label>Name
          <input
            v-model="r.label"
            type="text"
            aria-label="Related field name"
            @change="r.id = toFieldId(r.label) || r.id"
          >
        </label>
        <span class="small muted">In formulas: <code>{{ r.id }}</code></span>
      </div>
      <label>Follow
        <select
          :value="r.path[0] ? key(r.path[0].relationship, r.path[0].direction) : ''"
          aria-label="First relationship"
          @change="setStep(i, 0, ($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="o in optionsFrom(ds.concept)"
            :key="key(o.relationship.name, o.direction)"
            :value="key(o.relationship.name, o.direction)"
          >
            {{ o.label }} → {{ conceptLabel(o.target) }}
          </option>
        </select>
      </label>
      <label>then (optional)
        <select
          :value="r.path[1] ? key(r.path[1].relationship, r.path[1].direction) : ''"
          aria-label="Second relationship"
          @change="setStep(i, 1, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">
            Stop here
          </option>
          <option
            v-for="o in optionsFrom(endOf(i, 1))"
            :key="key(o.relationship.name, o.direction)"
            :value="key(o.relationship.name, o.direction)"
          >
            {{ o.label }} → {{ conceptLabel(o.target) }}
          </option>
        </select>
      </label>
      <div class="grid2">
        <label>Show
          <select
            :value="r.output"
            aria-label="Output"
            @change="setOutput(i, ($event.target as HTMLSelectElement).value as RelatedOutput)"
          >
            <option
              v-for="o in OUTPUTS"
              :key="o.value"
              :value="o.value"
            >
              {{ o.label }}
            </option>
          </select>
        </label>
        <label v-if="r.output === 'first' || r.output === 'list'">Attribute
          <select
            v-model="r.attribute"
            aria-label="Attribute"
          >
            <option
              v-for="a in attributesAt(i)"
              :key="a.name"
              :value="a.name"
            >
              {{ a.displayName }}
            </option>
          </select>
        </label>
        <span
          v-else
          class="small muted"
        >{{ conceptLabel(endOf(i, r.path.length)) }}</span>
      </div>
      <button
        type="button"
        class="link"
        @click="ds.related.splice(i, 1)"
      >
        Remove
      </button>
    </div>
    <button
      type="button"
      class="secondary"
      data-testid="add-related"
      @click="add"
    >
      Add related field
    </button>
  </div>
</template>
