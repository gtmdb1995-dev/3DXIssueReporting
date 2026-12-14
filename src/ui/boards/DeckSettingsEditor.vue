<script setup lang="ts">
/**
 * PowerPoint settings of a board: which visuals go into the deck, table paging, and one slide per
 * row of a table (agenda items, escalated objects). Emits the new settings (undefined = defaults).
 */
import { computed } from 'vue';
import {
  DEFAULT_ROW_SLIDES,
  DEFAULT_TABLE_ROWS,
  DEFAULT_TABLE_SLIDES,
  ROW_SLIDES_RANGE,
  setDeckNumber,
  setIncluded,
  setPerRow,
  setRowMax,
  TABLE_ROWS_RANGE,
  TABLE_SLIDES_RANGE,
  typedNumber,
  type BoardDef,
  type DeckSettings,
} from '../../engine';

const props = defineProps<{ board: BoardDef }>();
const emit = defineEmits<{ change: [deck: DeckSettings | undefined] }>();

const deck = computed<DeckSettings>(() => props.board.deck ?? {});
const visuals = computed(() => props.board.tabs.flatMap((t) => t.visuals.map((v) => ({ v, tab: t.name }))));
const included = (id: string) => !(deck.value.skip ?? []).includes(id);
const rowOf = (id: string) => deck.value.rowSlides?.find((r) => r.visual === id);
const summary = computed(() => {
  const out = visuals.value.filter((x) => included(x.v.id)).length;
  const rows = (deck.value.rowSlides ?? []).filter((r) => included(r.visual)).length;
  return `${out} of ${visuals.value.length} visuals${rows ? `, one slide per row for ${rows} table${rows > 1 ? 's' : ''}` : ''}`;
});
const valueOf = (e: Event) => (e.target as HTMLInputElement).value;
const checkedOf = (e: Event) => (e.target as HTMLInputElement).checked;

// The edits are the engine's (engine/deck.ts); this panel only wires them to the inputs.
const onIncluded = (id: string, e: Event) => emit('change', setIncluded(deck.value, id, checkedOf(e)));
const onPerRow = (id: string, e: Event) => emit('change', setPerRow(deck.value, id, checkedOf(e)));
const onRowMax = (id: string, e: Event) => emit('change', setRowMax(deck.value, id, typedNumber(valueOf(e))));
const onNumber = (key: 'tableRows' | 'maxTableSlides', e: Event) => emit('change', setDeckNumber(deck.value, key, typedNumber(valueOf(e))));
</script>

<template>
  <details
    class="deck-settings"
    data-testid="deck-settings"
  >
    <summary>PowerPoint slides: <b>{{ summary }}</b></summary>
    <p class="small muted">
      What the PowerPoint button puts in the deck. Left-out visuals stay on the board.
      "One slide per row" adds a slide for each row of a table (e.g. each agenda item), after the table.
    </p>
    <table class="small">
      <thead>
        <tr>
          <th scope="col">
            Visual
          </th>
          <th scope="col">
            Tab
          </th>
          <th scope="col">
            In the deck
          </th>
          <th scope="col">
            One slide per row
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="{ v, tab } in visuals"
          :key="v.id"
          :data-testid="`deck-visual-${v.id}`"
        >
          <td>{{ v.title || v.id }}</td>
          <td>{{ tab }}</td>
          <td>
            <input
              type="checkbox"
              :aria-label="`Put “${v.title || v.id}” in the deck`"
              :checked="included(v.id)"
              data-testid="deck-include"
              @change="onIncluded(v.id, $event)"
            >
          </td>
          <td>
            <span
              v-if="v.kind === 'table'"
              class="row"
            >
              <input
                type="checkbox"
                :aria-label="`One slide per row of “${v.title || v.id}”`"
                :checked="!!rowOf(v.id)"
                :disabled="!included(v.id)"
                data-testid="deck-per-row"
                @change="onPerRow(v.id, $event)"
              >
              <label
                v-if="rowOf(v.id)"
                class="row"
              >
                at most
                <input
                  type="number"
                  class="num"
                  :min="ROW_SLIDES_RANGE[0]"
                  :max="ROW_SLIDES_RANGE[1]"
                  :placeholder="String(DEFAULT_ROW_SLIDES)"
                  :value="rowOf(v.id)?.max ?? ''"
                  data-testid="deck-row-max"
                  @change="onRowMax(v.id, $event)"
                >
                slides
              </label>
            </span>
            <span
              v-else
              class="muted"
            >–</span>
          </td>
        </tr>
      </tbody>
    </table>
    <div class="row">
      <label class="row">
        Rows per table slide
        <input
          type="number"
          class="num"
          :min="TABLE_ROWS_RANGE[0]"
          :max="TABLE_ROWS_RANGE[1]"
          :placeholder="String(DEFAULT_TABLE_ROWS)"
          :value="deck.tableRows ?? ''"
          data-testid="deck-table-rows"
          @change="onNumber('tableRows', $event)"
        >
      </label>
      <label class="row">
        Slides per table at most
        <input
          type="number"
          class="num"
          :min="TABLE_SLIDES_RANGE[0]"
          :max="TABLE_SLIDES_RANGE[1]"
          :placeholder="String(DEFAULT_TABLE_SLIDES)"
          :value="deck.maxTableSlides ?? ''"
          data-testid="deck-table-slides"
          @change="onNumber('maxTableSlides', $event)"
        >
      </label>
    </div>
  </details>
</template>

<style scoped>
.deck-settings { margin: 8px 0; }
.deck-settings table { border-collapse: collapse; margin: 6px 0; }
.deck-settings th, .deck-settings td { text-align: left; padding: 2px 10px 2px 0; }
.num { width: 5em; }
</style>
