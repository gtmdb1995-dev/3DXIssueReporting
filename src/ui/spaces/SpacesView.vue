<script setup lang="ts">
/**
 * Space relations: is every logical part placed in its intended space? Four reports in one view
 * (parts per intended space, placed vs. not placed, wrong space, no intended space) and a list
 * from which a part that is not placed yet can be dragged to the native client: its intended
 * catalog part, to drop under the target volume. The widget reads only; it writes nothing.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { SchemaResponse } from '../../api/types';
import {
  dragContent,
  DRAG_MIME,
  MIN_REFRESH_MS,
  OFFLINE_DRAG_CONTEXT,
  runSpaceReport,
  spaceMatrix,
  spaceModelProblems,
  SPACE_STATUSES,
  SPACE_STATUS_LABELS,
  type Reader,
  type SpaceReport,
  type SpaceRow,
  type SpaceStatus,
} from '../../engine';
import { fileSlug, toCsv } from '../../export';
import { downloadFile } from '../download';

const props = defineProps<{ gateway: Reader & { clear?: () => void }; schema: SchemaResponse }>();

const report = shallowRef<SpaceReport | null>(null);
const error = ref('');
const loading = ref(false);
const problems = computed(() => spaceModelProblems(props.schema));

async function load() {
  if (problems.value.length) return;
  loading.value = true;
  error.value = '';
  try {
    report.value = await runSpaceReport(props.gateway, props.schema);
  } catch (err) {
    error.value = String(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// ---- Refresh, at most once a minute (as on reports) --------------------------------------------
const lastRefresh = ref(0);
const nowTick = ref(Date.now());
const ticker = setInterval(() => (nowTick.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(ticker));
const refreshWait = computed(() => Math.max(0, Math.ceil((lastRefresh.value + MIN_REFRESH_MS - nowTick.value) / 1000)));
function refresh() {
  if (refreshWait.value > 0) return;
  lastRefresh.value = Date.now();
  nowTick.value = lastRefresh.value;
  props.gateway.clear?.();
  void load();
}

// ---- filters -----------------------------------------------------------------------------------
const system = ref('');
const status = ref<SpaceStatus | ''>('');
const space = ref<string | null>(null);
const text = ref('');
const systems = computed(() => {
  const out = new Map<string, string>();
  for (const r of report.value?.rows ?? []) if (r.system) out.set(r.system.id, `${r.system.code} ${r.system.title}`);
  return [...out].sort((a, b) => a[1].localeCompare(b[1]));
});
const inSystem = computed(() => (report.value?.rows ?? []).filter((r) => !system.value || r.system?.id === system.value));
const matrix = computed(() => spaceMatrix(inSystem.value));
const totals = computed(() => {
  const out = new Map<SpaceStatus, number>();
  for (const r of inSystem.value) out.set(r.status, (out.get(r.status) ?? 0) + 1);
  return out;
});
const shown = computed(() => {
  const q = text.value.trim().toLowerCase();
  return inSystem.value.filter(
    (r) =>
      (!status.value || r.status === status.value) &&
      (space.value === null || (r.intendedSpace?.id ?? '') === space.value) &&
      (!q || [r.part.name, r.part.title, r.intendedSpace?.title, r.intendedPart?.name, r.physicalPart?.name].some((x) => x?.toLowerCase().includes(q))),
  );
});
function pick(s: SpaceStatus | '', sp: string | null = null) {
  const same = status.value === s && space.value === sp;
  status.value = same ? '' : s;
  space.value = same ? null : sp;
}
const filterText = computed(() =>
  [status.value ? SPACE_STATUS_LABELS[status.value] : '', space.value === null ? '' : (matrix.value.spaces.find((x) => x.key === space.value)?.label ?? '')].filter(Boolean).join(' · '),
);

// ---- drag to the native client ---------------------------------------------------------------
function onDragStart(e: DragEvent, r: SpaceRow) {
  if (!r.intendedPart || !e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(dragContent(r.intendedPart, OFFLINE_DRAG_CONTEXT)));
}
const draggable = (r: SpaceRow) => r.status === 'notPlaced' && !!r.intendedPart;

// ---- export ----------------------------------------------------------------------------------
function exportCsv() {
  const columns = ['Instance Identifier', 'Title', 'System', 'Intended Space', 'Intended Part', 'Physical Part', 'Volume', 'Actual Space', 'Drop Under', 'Status'].map((label, i) => ({
    id: `c${i}`,
    label,
    dataType: 'string' as const,
    role: 'field' as const,
  }));
  const rows = shown.value.map((r) => [
    r.part.name,
    r.part.title,
    r.system ? `${r.system.code} ${r.system.title}` : null,
    r.intendedSpace?.title ?? null,
    r.intendedPart?.name ?? null,
    r.physicalPart?.name ?? null,
    r.volume?.title ?? null,
    r.actualSpace?.title ?? null,
    r.targetVolume?.title ?? null,
    SPACE_STATUS_LABELS[r.status],
  ]);
  downloadFile(toCsv({ columns, rows }), 'text/csv;charset=utf-8', `${fileSlug('space relations')}.csv`);
}
</script>

<template>
  <main class="spaces">
    <p
      v-if="problems.length"
      role="alert"
      class="error"
    >
      {{ problems.join(' · ') }}
    </p>
    <template v-else>
      <header class="head">
        <div>
          <h2>Space relations</h2>
          <p class="muted small">
            Logical parts against their intended space (logical) and where their physical part is (physical).
          </p>
        </div>
        <div class="actions">
          <label class="field-inline">
            System
            <select
              v-model="system"
              data-testid="space-system"
            >
              <option value="">All systems</option>
              <option
                v-for="[id, label] in systems"
                :key="id"
                :value="id"
              >
                {{ label }}
              </option>
            </select>
          </label>
          <button
            type="button"
            class="secondary"
            data-testid="space-export"
            :disabled="!report"
            @click="exportCsv"
          >
            CSV
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="space-refresh"
            :disabled="loading || refreshWait > 0"
            @click="refresh"
          >
            {{ loading ? 'Loading…' : refreshWait > 0 ? `Refresh (${refreshWait} s)` : 'Refresh' }}
          </button>
        </div>
      </header>

      <p
        v-if="error"
        role="alert"
        class="error"
      >
        {{ error }}
      </p>
      <p
        v-if="report?.truncated"
        class="small muted"
      >
        Showing {{ report.rows.length }} of {{ report.total }} logical parts (the limit per refresh).
      </p>

      <section
        v-if="report"
        class="tiles"
        aria-label="Status"
      >
        <button
          v-for="s in SPACE_STATUSES"
          :key="s"
          type="button"
          class="tile"
          :class="[s, { on: status === s && space === null }]"
          :data-testid="`space-tile-${s}`"
          @click="pick(s)"
        >
          <span class="n">{{ totals.get(s) ?? 0 }}</span>
          <span>{{ SPACE_STATUS_LABELS[s] }}</span>
        </button>
      </section>

      <section
        v-if="report"
        class="panel"
      >
        <h3>Parts per intended space</h3>
        <div class="scroll">
          <table data-testid="space-matrix">
            <thead>
              <tr>
                <th>Intended space</th>
                <th
                  v-for="s in SPACE_STATUSES"
                  :key="s"
                  class="num"
                >
                  {{ SPACE_STATUS_LABELS[s] }}
                </th>
                <th class="num">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="sp in matrix.spaces"
                :key="sp.key"
              >
                <th>{{ sp.label }}</th>
                <td
                  v-for="s in SPACE_STATUSES"
                  :key="s"
                  class="num"
                >
                  <button
                    v-if="matrix.counts.get(sp.key)?.get(s)"
                    type="button"
                    class="cell"
                    :class="[s, { on: status === s && space === sp.key }]"
                    @click="pick(s, sp.key)"
                  >
                    {{ matrix.counts.get(sp.key)?.get(s) }}
                  </button>
                </td>
                <td class="num">
                  {{ [...(matrix.counts.get(sp.key)?.values() ?? [])].reduce((a, b) => a + b, 0) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-if="report"
        class="panel"
      >
        <div class="list-head">
          <h3>
            Logical parts <span class="count">{{ shown.length }}</span>
            <span
              v-if="filterText"
              class="chip"
            >{{ filterText }} <button
              type="button"
              aria-label="Clear the selection"
              @click="pick(status, space)"
            >✕</button></span>
          </h3>
          <input
            v-model="text"
            type="text"
            placeholder="Find a part, space or catalog part"
            aria-label="Find"
            data-testid="space-find"
          >
        </div>
        <p class="small muted">
          Not placed yet: drag the intended catalog part (⠿) to the native client and drop it under the volume shown in “Drop under”.
          The native client inserts it under your own account; this widget only reads.
        </p>
        <div class="scroll">
          <table data-testid="space-list">
            <thead>
              <tr>
                <th>Identifier</th>
                <th>Title</th>
                <th>System</th>
                <th>Intended space</th>
                <th>Intended part</th>
                <th>Physical part</th>
                <th>Actual space</th>
                <th>Drop under</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in shown.slice(0, 1000)"
                :key="r.part.id"
                data-testid="space-row"
              >
                <td>{{ r.part.name }}</td>
                <td>{{ r.part.title }}</td>
                <td>{{ r.system?.code }}</td>
                <td>{{ r.intendedSpace?.title }}</td>
                <td>
                  <span
                    v-if="draggable(r)"
                    class="drag"
                    draggable="true"
                    :title="`Drag ${r.intendedPart?.name} to the native client${r.targetVolume ? ` and drop it under ${r.targetVolume.title}` : ''}`"
                    data-testid="space-drag"
                    @dragstart="onDragStart($event, r)"
                  >⠿ {{ r.intendedPart?.name }}</span>
                  <span v-else>{{ r.intendedPart?.name }}</span>
                </td>
                <td>{{ r.physicalPart?.name }}</td>
                <td>{{ r.actualSpace?.title ?? (r.physicalPart && r.status !== 'implementMissing' ? '—' : '') }}</td>
                <td>
                  <template v-if="r.status === 'notPlaced'">
                    {{ r.targetVolume?.title ?? 'No volume of this system in this space yet' }}
                  </template>
                </td>
                <td>
                  <span
                    class="status"
                    :class="r.status"
                  >{{ SPACE_STATUS_LABELS[r.status] }}</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="shown.length > 1000"
            class="small muted"
          >
            Showing the first 1,000 of {{ shown.length }}; use the filters or CSV for the rest.
          </p>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.spaces { display: flex; flex-direction: column; gap: 14px; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.head h2 { margin: 0; font-size: 18px; }
.actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.field-inline { display: flex; gap: 6px; align-items: center; font-size: 13px; color: var(--mute); }
.small { font-size: 12px; }
.muted { color: var(--mute); margin: 0; }
.error { color: var(--bad); margin: 0; }
h3 { margin: 0; font-size: 14px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.tile { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border: 1px solid var(--rule); border-left-width: 5px; border-radius: 6px; background: #fff; color: var(--ink); cursor: pointer; text-align: left; font-size: 13px; }
.tile .n { font-size: 24px; font-weight: 700; }
.tile.on { outline: 2px solid var(--accent); }
.scroll { overflow: auto; max-height: 520px; }
table { border-collapse: collapse; width: 100%; font-size: 13px; background: #fff; }
th, td { border-bottom: 1px solid var(--rule); padding: 5px 8px; text-align: left; white-space: nowrap; }
thead th { position: sticky; top: 0; background: var(--panel); font-weight: 600; color: var(--mute); }
.num { text-align: right; }
.cell { border: 0; border-radius: 4px; padding: 1px 8px; cursor: pointer; font: inherit; font-weight: 600; }
.cell.on { outline: 2px solid var(--accent); }
.list-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.count { color: var(--mute); font-weight: 400; margin-left: 4px; }
.chip { margin-left: 8px; font-weight: 400; font-size: 12px; background: var(--accent-soft); color: var(--accent); border-radius: 99px; padding: 2px 4px 2px 10px; }
.chip button { border: 0; background: transparent; color: inherit; cursor: pointer; }
.drag { cursor: grab; padding: 1px 6px; border: 1px dashed var(--accent); border-radius: 4px; color: var(--accent); background: var(--accent-soft); user-select: none; }
.status { border-radius: 99px; padding: 1px 8px; font-size: 12px; }
/* Status colours: green = fine, red = wrong, amber = to check, blue = to do. */
.placed { border-left-color: var(--ok); }
.wrongSpace, .noVolume { border-left-color: var(--bad); }
.implementMissing, .noIntendedSpace { border-left-color: #b26a00; }
.notPlaced { border-left-color: var(--accent); }
.status.placed, .cell.placed { background: #e6f2e7; color: var(--ok); }
.status.wrongSpace, .status.noVolume, .cell.wrongSpace, .cell.noVolume { background: #fbe9e9; color: var(--bad); }
.status.implementMissing, .status.noIntendedSpace, .cell.implementMissing, .cell.noIntendedSpace { background: #fff3e0; color: #8a5200; }
.status.notPlaced, .cell.notPlaced { background: var(--accent-soft); color: var(--accent); }
</style>
