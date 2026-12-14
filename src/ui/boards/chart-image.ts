/**
 * Renders a chart off-screen to a PNG (for the PowerPoint export). Same option as on the board,
 * no animation, white background. Returns null where there is no canvas (e.g. a test DOM); the
 * deck then shows the chart's numbers as a table.
 */
import type { ChartData } from '../../engine';
import type { ChartPicture } from '../../export';
import { dataUrlBytes } from '../download';
import { chartOption, type OptionContext } from './chart-option';
import { echarts } from './echarts';

export const PICTURE_W = 960;
export const PICTURE_H = 440;
/** Half-width box on the tab overview slide. */
export const SMALL_W = 440;
export const SMALL_H = 270;

export function chartPicture(data: ChartData, context: OptionContext, width = PICTURE_W, height = PICTURE_H): ChartPicture | null {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;`;
  document.body.append(el);
  try {
    const chart = echarts.init(el, undefined, { renderer: 'canvas', width, height });
    try {
      chart.setOption({ ...chartOption(data, context), animation: false }, true);
      const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
      return url.startsWith('data:image/png') ? { png: dataUrlBytes(url), width, height } : null;
    } finally {
      chart.dispose();
    }
  } catch {
    return null;
  } finally {
    el.remove();
  }
}
