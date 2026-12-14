import { describe, expect, it } from 'vitest';
import { deckProblems, pruneDeck, setDeckNumber, setIncluded, setPerRow, setRowMax, tidyDeck, typedNumber, type DeckSettings, type DeckVisualInfo } from '../../src/engine';

/** The edits the PowerPoint settings panel and the board editor make (engine/deck.ts). */
const visuals: DeckVisualInfo[] = [
  { id: 'k', kind: 'kpi', title: 'Open' },
  { id: 'agenda', kind: 'table', title: 'Agenda' },
  { id: 'chart', kind: 'bar', title: 'By state' },
];

describe('deck settings edits', () => {
  it('tidies to undefined when everything is the default', () => {
    expect(tidyDeck({ skip: [], rowSlides: [], tableRows: Number.NaN })).toBeUndefined();
    expect(tidyDeck({ skip: ['k'], maxTableSlides: 3 })).toEqual({ skip: ['k'], maxTableSlides: 3 });
  });

  it('leaving a visual out ends its row slides; putting it back does not bring them back', () => {
    const d: DeckSettings = { rowSlides: [{ visual: 'agenda', max: 5 }] };
    const out = setIncluded(d, 'agenda', false);
    expect(out).toEqual({ skip: ['agenda'] });
    expect(setIncluded(out, 'agenda', true)).toBeUndefined();
    expect(setIncluded(undefined, 'chart', false)).toEqual({ skip: ['chart'] });
  });

  it('switches row slides and their limit', () => {
    const on = setPerRow(undefined, 'agenda', true);
    expect(on).toEqual({ rowSlides: [{ visual: 'agenda' }] });
    expect(setRowMax(on, 'agenda', 12)).toEqual({ rowSlides: [{ visual: 'agenda', max: 12 }] });
    expect(setRowMax({ rowSlides: [{ visual: 'agenda', title: ['name'], max: 12 }] }, 'agenda', undefined)).toEqual({ rowSlides: [{ visual: 'agenda', title: ['name'] }] });
    expect(setPerRow(on, 'agenda', false)).toBeUndefined();
  });

  it('sets the table numbers; a blank box means the default', () => {
    expect(setDeckNumber(undefined, 'tableRows', typedNumber('8'))).toEqual({ tableRows: 8 });
    expect(setDeckNumber({ tableRows: 8 }, 'tableRows', typedNumber(' '))).toBeUndefined();
  });

  it('prunes settings of visuals that are gone or no longer a table, and keeps the object when nothing changes', () => {
    const d: DeckSettings = { skip: ['gone', 'k'], tableRows: 8, rowSlides: [{ visual: 'agenda' }] };
    expect(pruneDeck(d, visuals)).toEqual({ skip: ['k'], tableRows: 8, rowSlides: [{ visual: 'agenda' }] });
    const fine: DeckSettings = { skip: ['k'], rowSlides: [{ visual: 'agenda' }] };
    expect(pruneDeck(fine, visuals)).toBe(fine);
    // The agenda table became a bar chart: its row slides go, so the board stays valid.
    const asBar = visuals.map((v) => (v.id === 'agenda' ? { ...v, kind: 'bar' as const } : v));
    expect(deckProblems(fine, asBar)).toEqual(['PowerPoint: one slide per row works on tables only ("Agenda")']);
    expect(pruneDeck(fine, asBar)).toEqual({ skip: ['k'] });
    expect(deckProblems(pruneDeck(fine, asBar), asBar)).toEqual([]);
  });
});
