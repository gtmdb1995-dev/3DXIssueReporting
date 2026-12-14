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
  TABLE_ROWS_RANGE,
  TABLE_SLIDES_RANGE,
  type BoardDef,
  type DeckSettings,
  type RowSlides,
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

/** Emits the settings without empty parts, or undefined when everything is the default. */
function update(next: DeckSettings) {
  const tidy: DeckSettings = {
    ...(next.skip?.length ? { skip: next.skip } : {}),
    ...(next.tableRows !== undefined && !Number.isNaN(next.tableRows) ? { tableRows: next.tableRows } : {}),
    ...(next.maxTableSlides !== undefined && !Number.isNaN(next.maxTableSlides) ? { maxTableSlides: next.maxTableSlides } : {}),
    ...(next.rowSlides?.length ? { rowSlides: next.rowSlides } : {}),
  };
  emit('change', Object.keys(tidy).length ? tidy : undefined);
}
function setIncluded(id: string, on: boolean) {
  const skip = (deck.value.skip ?? []).filter((x) => x !== id);
  // A left-out table gets no row slides either, so its "one slide per row" ends with it.
  const rowSlides = (deck.value.rowSlides ?? []).filter((r) => on || r.visual !== id);
  update({ ...deck.value, skip: on ? skip : [...skip, id], rowSlides });
}
function setPerRow(id: string, on: boolean) {
  const rest = (deck.value.rowSlides ?? []).filter((r) => r.visual !== id);
  update({ ...deck.value, rowSlides: on ? [...rest, { visual: id }] : rest });
}
const whole = (raw: string): number | undefined => (raw.trim() === '' ? undefined : Number(raw));
function setRowMax(id: string, raw: string) {
  const max = whole(raw);
  update({
    ...deck.value,
    rowSlides: (deck.value.rowSlides ?? []).map((r): RowSlides => {
      if (r.visual !== id) return r;
      return max === undefined ? { visual: r.visual, ...(r.title ? { title: r.title } : {}) } : { ...r, max };
    }),
  });
}
function setNumber(key: 'tableRows' | 'maxTableSlides', raw: string) {
  // update() drops undefined numbers, so the default applies again.
  update({ ...deck.value, [key]: whole(raw) });
}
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
              @change="setIncluded(v.id, ($event.target as HTMLInputElement).checked)"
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
                @change="setPerRow(v.id, ($event.target as HTMLInputElement).checked)"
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
                  @change="setRowMax(v.id, ($event.target as HTMLInputElement).value)"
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
          @change="setNumber('tableRows', ($event.target as HTMLInputElement).value)"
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
          @change="setNumber('maxTableSlides', ($event.target as HTMLInputElement).value)"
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
