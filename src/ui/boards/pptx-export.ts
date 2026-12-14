/**
 * PowerPoint export of a board: every tab with the board filters only (no cross-filter or
 * drill-through), visuals left out by the deck settings skipped, charts drawn as pictures.
 * The board view supplies how a visual is computed and shown; the layout is export/board-deck.ts.
 */
import type { BoardDef, VisualData, VisualDef } from '../../engine';
import { boardSlides, fileSlug, toPptx, type DeckInput, type DeckVisual } from '../../export';
import { downloadFile } from '../download';
import { chartPicture, SMALL_H, SMALL_W } from './chart-image';
import type { OptionContext } from './chart-option';

const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** What the board view knows about a stored visual. */
export interface BoardVisuals {
  /** The visual's data with the board filters; `error` or `hint` when there is none. */
  compute(stored: VisualDef): { data: VisualData | null; error: string; hint?: string };
  /** The visual as shown (a report visual compiled to its view). */
  view(stored: VisualDef): VisualDef;
  /** Labels and formats for drawing a chart. */
  context(stored: VisualDef): OptionContext;
}

function deckVisual(stored: VisualDef, visuals: BoardVisuals): DeckVisual {
  const c = visuals.compute(stored);
  const chart = c.data?.kind === 'chart' ? c.data : null;
  const picture = chart && chartPicture(chart, visuals.context(stored));
  const smallPicture = chart && chartPicture(chart, visuals.context(stored), SMALL_W, SMALL_H);
  return {
    def: visuals.view(stored),
    data: c.data,
    ...(c.error || c.hint ? { error: c.error || c.hint } : {}),
    ...(picture ? { picture } : {}),
    ...(smallPicture ? { smallPicture } : {}),
  };
}

/** The deck input for a board: computes every visual in the deck and draws its charts. */
export function boardDeckInput(board: BoardDef, today: string, visuals: BoardVisuals): DeckInput {
  const skip = new Set(board.deck?.skip ?? []);
  return {
    name: board.name,
    asOf: today,
    filters: board.filters,
    tabs: board.tabs.map((t) => ({ name: t.name, visuals: t.visuals.filter((v) => !skip.has(v.id)).map((v) => deckVisual(v, visuals)) })),
    ...(board.deck ? { deck: board.deck } : {}),
  };
}

/**
 * Builds the deck and downloads it as "<board>-<date>.pptx". Waits one task first, so the page
 * can show that the export is running before chart drawing and zipping keep it busy.
 */
export async function downloadBoardPptx(board: BoardDef, today: string, visuals: BoardVisuals): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const slides = boardSlides(boardDeckInput(board, today, visuals));
  downloadFile(toPptx({ title: board.name, slides }), PPTX_TYPE, `${fileSlug(board.name, 'board')}-${today}.pptx`);
}
