import { describe, expect, it } from 'vitest'
import { EditorState } from 'prosemirror-state'
import { history, undoDepth, redoDepth } from 'prosemirror-history'
import { screenplaySchema } from '@/core/schema/screenplay'
import {
  PAGE_CONTENT_HEIGHT_PX,
  PAGE_MARGIN_PX,
  computePageBreaks,
  layoutsEqual,
  pageForPos,
  paginationKey,
  paginationPlugin,
} from './pagination'
import type { MeasuredBlock } from './pagination'

function makeBlocks(
  specs: Array<{ type: string; height: number; marginTop?: number; marginBottom?: number }>,
): MeasuredBlock[] {
  let pos = 0
  return specs.map((s) => {
    const block: MeasuredBlock = {
      pos,
      nodeSize: 10,
      type: s.type,
      height: s.height,
      marginTop: s.marginTop ?? 0,
      marginBottom: s.marginBottom ?? 0,
    }
    pos += block.nodeSize
    return block
  })
}

describe('computePageBreaks', () => {
  it('returns 1 page and no breaks for an empty document', () => {
    const layout = computePageBreaks([], 'screenplay')
    expect(layout.totalPages).toBe(1)
    expect(layout.breaks).toEqual([])
    expect(layout.firstPageHeaderHeight).toBe(PAGE_MARGIN_PX)
    expect(layout.lastPageSpacerHeight).toBe(PAGE_CONTENT_HEIGHT_PX)
    expect(layout.lastPageFooterHeight).toBe(PAGE_MARGIN_PX)
  })

  it('keeps content fitting within 9in on a single page with exact filler calculation', () => {
    const blocks = makeBlocks([
      { type: 'scene_heading', height: 20, marginTop: 0, marginBottom: 14 },
      { type: 'action', height: 60, marginTop: 14, marginBottom: 14 },
      { type: 'action', height: 40, marginTop: 14, marginBottom: 14 },
    ])
    // usedHeight = 20 + max(14,14) + 60 + max(14,14) + 40 = 148
    // lastBlock.marginBottom = 14 -> spacer = 864 - 148 - 14 = 702
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.totalPages).toBe(1)
    expect(layout.breaks).toEqual([])
    expect(layout.lastPageSpacerHeight).toBe(PAGE_CONTENT_HEIGHT_PX - 148 - 14)
    expect(layout.lastPageFooterHeight).toBe(PAGE_MARGIN_PX)
  })

  it('inserts a page break before the first overflowing block with collapsed margin math', () => {
    const blocks = makeBlocks([
      { type: 'action', height: 500, marginTop: 14, marginBottom: 14 },
      { type: 'action', height: 340, marginTop: 14, marginBottom: 14 }, // 500 + 14 + 340 = 854 <= 864
      { type: 'action', height: 40, marginTop: 14, marginBottom: 14 }, // 854 + 14 + 40 = 908 > 864 -> Page 2!
    ])
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.totalPages).toBe(2)
    expect(layout.breaks).toHaveLength(1)
    expect(layout.firstPageHeaderHeight).toBe(PAGE_MARGIN_PX - 14)

    const br = layout.breaks[0]!
    expect(br.pos).toBe(20) // block index 2 starts at pos 20
    expect(br.pageBefore).toBe(1)
    expect(br.pageAfter).toBe(2)
    // 854 + 14 (prev marginBottom) = 868 -> 4px margin overflow absorbed into 96px footer
    expect(br.spacerHeight).toBe(0)
    expect(br.footerHeight).toBe(PAGE_MARGIN_PX - 4)
    expect(br.headerHeight).toBe(PAGE_MARGIN_PX - 14)
    expect(layout.lastPageSpacerHeight).toBe(PAGE_CONTENT_HEIGHT_PX - 40 - 14)
  })

  it('prevents orphaned scene_heading at the bottom of a screenplay page', () => {
    const blocks = makeBlocks([
      { type: 'action', height: 800, marginTop: 0, marginBottom: 14 },
      { type: 'scene_heading', height: 20, marginTop: 28, marginBottom: 14 }, // 800+28+20 = 848 <= 864 alone!
      { type: 'action', height: 40, marginTop: 14, marginBottom: 14 }, // with next action: 848+14+40 = 902 > 864
    ])
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.totalPages).toBe(2)
    expect(layout.breaks).toHaveLength(1)
    // Break must happen BEFORE scene_heading (pos 10), not after it (pos 20)
    expect(layout.breaks[0]!.pos).toBe(10)
    expect(layout.breaks[0]!.spacerHeight).toBe(PAGE_CONTENT_HEIGHT_PX - 800 - 14)
  })

  it('keeps character + parenthetical + dialogue together across a screenplay page break', () => {
    const blocks = makeBlocks([
      { type: 'action', height: 780, marginTop: 0, marginBottom: 14 },
      { type: 'character', height: 20, marginTop: 20, marginBottom: 0 }, // 780+20+20 = 820
      { type: 'parenthetical', height: 18, marginTop: 0, marginBottom: 0 }, // 820+18 = 838
      { type: 'dialogue', height: 40, marginTop: 0, marginBottom: 8 }, // 838+40 = 878 > 864
    ])
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.totalPages).toBe(2)
    expect(layout.breaks).toHaveLength(1)
    // Break must happen BEFORE character (pos 10)
    expect(layout.breaks[0]!.pos).toBe(10)
  })

  it('keeps heading + subtitle + first paragraph together in novel mode', () => {
    const blocks = makeBlocks([
      { type: 'paragraph', height: 750, marginTop: 0, marginBottom: 0 },
      { type: 'heading', height: 40, marginTop: 0, marginBottom: 4 },
      { type: 'subtitle', height: 24, marginTop: 0, marginBottom: 40 },
      { type: 'paragraph', height: 60, marginTop: 0, marginBottom: 0 }, // group = 40+4+24+40+60 = 168; 750+168 = 918 > 864
    ])
    const layout = computePageBreaks(blocks, 'novel')
    expect(layout.totalPages).toBe(2)
    expect(layout.breaks).toHaveLength(1)
    expect(layout.breaks[0]!.pos).toBe(10) // before heading
  })

  it('handles a single oversized block taller than 1 page without infinite loops', () => {
    const blocks = makeBlocks([
      { type: 'action', height: 1200, marginTop: 0, marginBottom: 14 }, // spans 2 pages
      { type: 'action', height: 40, marginTop: 14, marginBottom: 14 }, // starts on Page 3
    ])
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.breaks).toHaveLength(1)
    expect(layout.breaks[0]!.pageBefore).toBe(2)
    expect(layout.breaks[0]!.pageAfter).toBe(3)
    expect(layout.totalPages).toBe(3)
  })

  it('spans multiple pages accurately across a long screenplay', () => {
    // 30 blocks of 100px each (gap 0) -> 8 blocks per page (800px <= 864px)
    // 30 / 8 = 3 full pages (24 blocks) + 6 blocks on page 4 -> 4 pages, 3 breaks
    const blocks = makeBlocks(Array.from({ length: 30 }, () => ({ type: 'action', height: 100 })))
    const layout = computePageBreaks(blocks, 'screenplay')
    expect(layout.totalPages).toBe(4)
    expect(layout.breaks.map((b) => [b.pos, b.pageBefore, b.pageAfter])).toEqual([
      [80, 1, 2],
      [160, 2, 3],
      [240, 3, 4],
    ])
  })
})

describe('pageForPos', () => {
  it('maps ProseMirror positions to the exact 1-based page number', () => {
    const breaks = [
      { pos: 50, pageBefore: 1, pageAfter: 2, spacerHeight: 10, footerHeight: 96, headerHeight: 96 },
      { pos: 120, pageBefore: 2, pageAfter: 3, spacerHeight: 10, footerHeight: 96, headerHeight: 96 },
    ]
    expect(pageForPos(breaks, 1)).toBe(1)
    expect(pageForPos(breaks, 49)).toBe(1)
    expect(pageForPos(breaks, 50)).toBe(2)
    expect(pageForPos(breaks, 51)).toBe(2)
    expect(pageForPos(breaks, 119)).toBe(2)
    expect(pageForPos(breaks, 120)).toBe(3)
    expect(pageForPos(breaks, 200)).toBe(3)
  })
})

describe('layoutsEqual', () => {
  it('treats sub-pixel spacer differences within 0.5px as equal to prevent update loops', () => {
    const a = computePageBreaks(makeBlocks([{ type: 'action', height: 100 }]), 'screenplay')
    const b = { ...a, lastPageSpacerHeight: a.lastPageSpacerHeight + 0.25 }
    const c = { ...a, lastPageSpacerHeight: a.lastPageSpacerHeight + 2 }
    expect(layoutsEqual(a, b)).toBe(true)
    expect(layoutsEqual(a, c)).toBe(false)
  })
})

describe('paginationPlugin ProseMirror integration', () => {
  it('updates decorations via meta transaction without polluting undo/redo history', () => {
    const doc = screenplaySchema.nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'scene_heading', content: [{ type: 'text', text: 'INT. CASA - GIORNO' }] },
        { type: 'action', content: [{ type: 'text', text: 'Marco apre la porta.' }] },
      ],
    })
    const plugin = paginationPlugin({
      mode: 'screenplay',
      getEnabled: () => true,
      getShowPageNumbers: () => true,
    })

    const state = EditorState.create({ doc, plugins: [history(), plugin] })
    expect(undoDepth(state)).toBe(0)
    expect(redoDepth(state)).toBe(0)

    const secondBlockPos = doc.child(0).nodeSize
    const nextLayout = {
      breaks: [
        {
          pos: secondBlockPos,
          pageBefore: 1,
          pageAfter: 2,
          spacerHeight: 50,
          footerHeight: 96,
          headerHeight: 82,
        },
      ],
      totalPages: 2,
      firstPageHeaderHeight: 96,
      lastPageSpacerHeight: 800,
      lastPageFooterHeight: 96,
    }

    const nextState = state.apply(
      state.tr
        .setMeta(paginationKey, { layout: nextLayout, enabled: true, showPageNumbers: true })
        .setMeta('addToHistory', false),
    )

    expect(undoDepth(nextState)).toBe(0)
    expect(redoDepth(nextState)).toBe(0)
    expect(nextState.doc.eq(state.doc)).toBe(true)

    const pState = paginationKey.getState(nextState)
    expect(pState?.layout.totalPages).toBe(2)
    expect(pState?.decorations.find()).toHaveLength(1)
    expect(pState?.decorations.find()[0]!.from).toBe(secondBlockPos)
  })
})
