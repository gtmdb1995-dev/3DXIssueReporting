<!--
  DEVELOPER NOTE – the Request inspector (bottom of the app)
  Shows every request the gateway handled: sent or refused, method, path, purpose, size, time.
  It is there so users and reviewers can see the widget only reads.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { RequestLog, RequestLogEntry } from '../api/gateway';
import { formatBytes } from './format';

const props = defineProps<{ log: RequestLog }>();

const entries = ref<readonly RequestLogEntry[]>(props.log.all());
const open = ref<number | null>(null);
const unsubscribe = props.log.subscribe((all) => {
  entries.value = all;
});
onBeforeUnmount(unsubscribe);

const newestFirst = computed(() => [...entries.value].reverse());
const rejected = computed(() => entries.value.filter((e) => e.outcome === 'rejected').length);

const time = (ms: number) => new Date(ms).toLocaleTimeString();
const pretty = (v: unknown) => JSON.stringify(v, null, 2);
function toggle(id: number) {
  open.value = open.value === id ? null : id;
}
</script>

<template>
  <section
    class="inspector"
    aria-label="Request inspector"
    data-testid="inspector"
  >
    <header>
      <h2>Request inspector</h2>
      <span class="muted">
        {{ entries.length }} {{ entries.length === 1 ? 'call' : 'calls' }} through the read-only gate ·
        <span :class="{ warn: rejected > 0 }">{{ rejected }} rejected</span>
      </span>
      <button
        type="button"
        class="link"
        @click="log.clear()"
      >
        Clear
      </button>
    </header>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Result</th>
            <th>Method</th>
            <th>Path</th>
            <th>Purpose</th>
            <th class="num">
              Status
            </th>
            <th class="num">
              Size
            </th>
            <th class="num">
              ms
            </th>
          </tr>
        </thead>
        <tbody>
          <template
            v-for="e in newestFirst"
            :key="e.id"
          >
            <tr
              :class="['call', e.outcome]"
              tabindex="0"
              :aria-expanded="open === e.id"
              data-testid="call"
              @click="toggle(e.id)"
              @keydown.enter="toggle(e.id)"
            >
              <td>{{ time(e.time) }}</td>
              <td>
                <span :class="['badge', e.outcome]">{{ e.outcome === 'ok' ? 'sent' : e.outcome }}</span>
              </td>
              <td data-col="method">
                {{ e.method }}
              </td>
              <td
                class="path"
                data-col="path"
              >
                {{ e.service }}/{{ e.path }}
              </td>
              <td>{{ e.purpose }}</td>
              <td class="num">
                {{ e.status ?? '' }}
              </td>
              <td class="num">
                {{ formatBytes(e.responseBytes) }}
              </td>
              <td class="num">
                {{ e.durationMs ?? '' }}
              </td>
            </tr>
            <tr
              v-if="open === e.id"
              class="detail"
            >
              <td colspan="8">
                <p v-if="e.reason">
                  <strong>Reason:</strong> {{ e.reason }}
                </p>
                <p v-if="e.endpoint">
                  <strong>Endpoint:</strong> {{ e.endpoint }} (config/endpoints.json)
                </p>
                <div
                  v-if="e.query"
                  class="code"
                >
                  <strong>Query</strong>
                  <pre>{{ pretty(e.query) }}</pre>
                </div>
                <div
                  v-if="e.body !== undefined"
                  class="code"
                >
                  <strong>Body</strong>
                  <pre>{{ pretty(e.body) }}</pre>
                </div>
              </td>
            </tr>
          </template>
          <tr v-if="entries.length === 0">
            <td
              colspan="8"
              class="empty"
            >
              No calls yet.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
