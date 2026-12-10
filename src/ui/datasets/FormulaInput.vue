<!--
  DEVELOPER NOTE – a formula text box with field suggestions and live error checking
  (engine/formula.ts parses formulas; nothing is ever run with eval).
-->
<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DataType } from '../../api/types';
import { compileFormula, FormulaError, type FieldInfo } from '../../engine';

const props = defineProps<{ fields: readonly FieldInfo[]; label: string; placeholder?: string; optional?: boolean; testid?: string }>();
const model = defineModel<string>({ default: '' });
const input = ref<HTMLInputElement | null>(null);
const showHelp = ref(false);

const error = computed(() => {
  if (model.value.trim() === '') return props.optional ? '' : 'Enter a formula';
  try {
    compileFormula(model.value, new Map<string, DataType>(props.fields.map((f) => [f.id, f.dataType])));
    return '';
  } catch (err) {
    return err instanceof FormulaError ? `${err.message} (at character ${err.position + 1})` : String(err);
  }
});

function insert(text: string) {
  const el = input.value;
  const start = el?.selectionStart ?? model.value.length;
  const end = el?.selectionEnd ?? model.value.length;
  model.value = model.value.slice(0, start) + text + model.value.slice(end);
  requestAnimationFrame(() => {
    el?.focus();
    el?.setSelectionRange(start + text.length, start + text.length);
  });
}
</script>

<template>
  <div class="formula">
    <input
      ref="input"
      v-model="model"
      type="text"
      class="code-input"
      spellcheck="false"
      :aria-label="label"
      :aria-invalid="!!error"
      :placeholder="placeholder"
      :data-testid="testid"
    >
    <p
      v-if="error"
      class="warn small"
    >
      {{ error }}
    </p>
    <button
      type="button"
      class="link small"
      :aria-expanded="showHelp"
      @click="showHelp = !showHelp"
    >
      {{ showHelp ? 'Hide fields and functions' : 'Fields and functions' }}
    </button>
    <div
      v-if="showHelp"
      class="help"
    >
      <p class="small muted">
        Click to insert. Dates: <code>today() - created</code> gives days. Text in "quotes".
      </p>
      <div class="chips">
        <button
          v-for="f in fields"
          :key="f.id"
          type="button"
          class="chip"
          :title="`${f.label} (${f.dataType})`"
          @click="insert(f.id)"
        >
          {{ f.id }}
        </button>
      </div>
      <div class="chips">
        <button
          v-for="fn in ['today()', 'if(, , )', 'isEmpty()', 'coalesce(, )', 'days(, )', 'round(, 1)', 'contains(, \'\')', 'and', 'or', 'not']"
          :key="fn"
          type="button"
          class="chip fn"
          @click="insert(fn)"
        >
          {{ fn }}
        </button>
      </div>
    </div>
  </div>
</template>
