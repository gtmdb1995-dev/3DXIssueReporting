<!--
  DEVELOPER NOTE – draws one chart with ECharts (bundled), from the options in chart-option.ts.
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData } from '../../engine';
import { chartOption, type OptionContext } from './chart-option';
import { echarts, type ECharts } from './echarts';

const props = defineProps<{ data: ChartData; context: OptionContext; title: string }>();
const emit = defineEmits<{ select: [category: string, seriesId: string | undefined] }>();

const el = ref<HTMLDivElement | null>(null);
let chart: ECharts | null = null;
let observer: ResizeObserver | null = null;

function draw() {
  if (!chart) return;
  chart.setOption(chartOption(props.data, props.context), true);
}

onMounted(() => {
  if (!el.value) return;
  try {
    chart = echarts.init(el.value, undefined, { renderer: 'canvas' });
  } catch {
    chart = null; // no canvas (e.g. a test DOM): the data list below the chart still works
    return;
  }
  chart.on('click', (p: { dataIndex?: number; seriesIndex?: number }) => {
    const category = props.data.categories[p.dataIndex ?? -1];
    if (category === undefined) return;
    const series = props.data.chart === 'donut' ? undefined : props.data.series[p.seriesIndex ?? -1]?.id;
    emit('select', category, series);
  });
  draw();
  observer = new ResizeObserver(() => chart?.resize());
  observer.observe(el.value);
});
watch(() => [props.data, props.context], draw);
onBeforeUnmount(() => {
  observer?.disconnect();
  chart?.dispose();
  chart = null;
});

/** The chart as a PNG data URL (twice the screen size, white background). */
function toPng(): string | null {
  return chart ? chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' }) : null;
}
defineExpose({ toPng });
</script>

<template>
  <div
    ref="el"
    class="chart"
    role="img"
    :aria-label="`${title}: chart; the same numbers are in the data list`"
    data-testid="chart"
  />
</template>
