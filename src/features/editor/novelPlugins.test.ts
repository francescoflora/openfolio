import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import type { Transaction } from 'prosemirror-state'
import type { JSONContent } from '@/core/json'
import { proseSchema } from '@/core/schema/prose'
import { ensureNovelSubtitle, isNovelChapterElement, novelInitialSelection, novelKeymap, novelSubtitleVisibilityPlugin, setNovelBlock } from './novelPlugins'

function stateOf(content: JSONContent[]): EditorState {
  return EditorState.create({ doc: proseSchema.nodeFromJSON({ type: 'doc', content }) })
}

function at(state: EditorState, pos: number): EditorState {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)))
}

function runEnter(state: EditorState): EditorState {
  const binding = novelKeymap(proseSchema).Enter
  let current = state
  binding(state, (tr: Transaction) => {
    current = current.apply(tr)
  })
  return current
}

describe('novelKeymap', () => {
  it('splits a non-empty chapter heading into an optional subtitle below it', () => {
    const initial = stateOf([
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'CAPITOLO 1' }],
      },
    ])
    const next = runEnter(at(initial, 11))
    expect(next.doc.childCount).toBe(2)
    expect(next.doc.child(0).type.name).toBe('heading')
    expect(next.doc.child(0).textContent).toBe('CAPITOLO 1')
    expect(next.doc.child(1).type.name).toBe('subtitle')
    expect(next.doc.child(1).textContent).toBe('')
  })

  it('converts an empty chapter heading to paragraph on Enter', () => {
    const initial = stateOf([
      {
        type: 'heading',
        attrs: { level: 1 },
      },
    ])
    const next = runEnter(at(initial, 1))
    expect(next.doc.childCount).toBe(1)
    expect(next.doc.child(0).type.name).toBe('paragraph')
  })

  it('splits a non-empty subtitle into a paragraph below it', () => {
    const initial = stateOf([
      {
        type: 'subtitle',
        content: [{ type: 'text', text: 'Sotto' }],
      },
    ])
    const next = runEnter(at(initial, 6))
    expect(next.doc.childCount).toBe(2)
    expect(next.doc.child(0).type.name).toBe('subtitle')
    expect(next.doc.child(0).textContent).toBe('Sotto')
    expect(next.doc.child(1).type.name).toBe('paragraph')
    expect(next.doc.child(1).textContent).toBe('')
  })

  it('moves from an empty subtitle to the following paragraph on Enter, keeping the subtitle slot', () => {
    const initial = stateOf([
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'Titolo' }],
      },
      { type: 'subtitle' },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Testo' }],
      },
    ])
    const next = runEnter(at(initial, 9))
    expect(next.doc.childCount).toBe(3)
    expect(next.doc.child(1).type.name).toBe('subtitle')
    expect(next.doc.child(2).type.name).toBe('paragraph')
    expect(next.doc.child(2).textContent).toBe('Testo')
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('creates a paragraph after a lone empty subtitle on Enter, keeping the subtitle slot', () => {
    const initial = stateOf([{ type: 'subtitle' }])
    const next = runEnter(at(initial, 1))
    expect(next.doc.childCount).toBe(2)
    expect(next.doc.child(0).type.name).toBe('subtitle')
    expect(next.doc.child(1).type.name).toBe('paragraph')
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('moves from the heading into the existing subtitle instead of duplicating it', () => {
    const initial = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle' },
      { type: 'paragraph' },
    ])
    const next = runEnter(at(initial, 5))
    expect(next.doc.content.content.map((n) => n.type.name)).toEqual(['heading', 'subtitle', 'paragraph'])
    expect(next.selection.$from.parent.type.name).toBe('subtitle')
  })

  it('returns false when cursor is on normal paragraph to let baseKeymap handle it', () => {
    const initial = stateOf([
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Paragrafo di testo' }],
      },
    ])
    const binding = novelKeymap(proseSchema).Enter
    const handled = binding(at(initial, 5))
    expect(handled).toBe(false)
  })
})

function runNovelBlock(state: EditorState, name: 'heading' | 'paragraph'): EditorState {
  const binding = setNovelBlock(proseSchema, name)
  let current = state
  binding(state, (tr: Transaction) => {
    current = current.apply(tr)
  })
  return current
}

describe('ensureNovelSubtitle', () => {
  it('inserts an empty subtitle right after the heading when missing', () => {
    const doc = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Testo' }] },
    ]).doc
    const next = ensureNovelSubtitle(doc, proseSchema)
    expect(next.content.content.map((n) => n.type.name)).toEqual(['heading', 'subtitle', 'paragraph'])
    expect(next.child(1).content.size).toBe(0)
  })

  it('leaves an existing subtitle untouched', () => {
    const doc = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle', content: [{ type: 'text', text: 'Sotto' }] },
      { type: 'paragraph' },
    ]).doc
    expect(ensureNovelSubtitle(doc, proseSchema)).toBe(doc)
  })
})

describe('novelInitialSelection', () => {
  it('starts on the empty optional subtitle right below the heading', () => {
    const doc = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle' },
      { type: 'paragraph' },
    ]).doc
    const selection = novelInitialSelection(doc)
    expect(selection?.$from.parent.type.name).toBe('subtitle')
  })

  it('falls back to the first paragraph when the subtitle has text', () => {
    const doc = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle', content: [{ type: 'text', text: 'Sotto' }] },
      { type: 'paragraph' },
    ]).doc
    const selection = novelInitialSelection(doc)
    expect(selection?.$from.parent.type.name).toBe('paragraph')
  })
})

function subtitleHidden(state: EditorState): boolean {
  const plugin = novelSubtitleVisibilityPlugin()
  const decorations = plugin.props.decorations as unknown as (s: EditorState) => {
    find(): { type: { attrs: Record<string, unknown> } }[]
  }
  return decorations(state).find().some((d) => String(d.type.attrs.class ?? '').includes('novel-subtitle-hidden'))
}

const defaultChapter: JSONContent[] = [
  { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
  { type: 'subtitle' },
  { type: 'paragraph' },
]

describe('novelSubtitleVisibilityPlugin', () => {
  it('hides the empty subtitle when the cursor is in the paragraph', () => {
    const initial = stateOf(defaultChapter)
    const paraPos = initial.doc.child(0).nodeSize + initial.doc.child(1).nodeSize + 1
    expect(subtitleHidden(at(initial, paraPos))).toBe(true)
  })

  it('shows the empty subtitle when the cursor is on the heading or subtitle', () => {
    const initial = stateOf(defaultChapter)
    const subPos = initial.doc.child(0).nodeSize + 1
    expect(subtitleHidden(at(initial, 5))).toBe(false)
    expect(subtitleHidden(at(initial, subPos))).toBe(false)
  })

  it('never hides a subtitle that has text', () => {
    const initial = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle', content: [{ type: 'text', text: 'Sotto' }] },
      { type: 'paragraph' },
    ])
    const paraPos = initial.doc.child(0).nodeSize + initial.doc.child(1).nodeSize + 1
    expect(subtitleHidden(at(initial, paraPos))).toBe(false)
  })
})

describe('isNovelChapterElement', () => {
  it('treats heading and subtitle as chapter elements', () => {
    expect(isNovelChapterElement('heading')).toBe(true)
    expect(isNovelChapterElement('subtitle')).toBe(true)
    expect(isNovelChapterElement('paragraph')).toBe(false)
    expect(isNovelChapterElement(null)).toBe(false)
  })
})

describe('setNovelBlock', () => {
  it('moves from the subtitle to the existing heading instead of converting it', () => {
    const initial = stateOf(defaultChapter)
    const subPos = initial.doc.child(0).nodeSize + 1
    const next = runNovelBlock(at(initial, subPos), 'heading')
    expect(next.doc.content.content.map((n) => n.type.name)).toEqual(['heading', 'subtitle', 'paragraph'])
    expect(next.selection.$from.parent.type.name).toBe('heading')
  })

  it('moves from the subtitle to the existing paragraph without converting the slot', () => {
    const initial = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle' },
      { type: 'paragraph', content: [{ type: 'text', text: 'Testo' }] },
    ])
    const subPos = initial.doc.child(0).nodeSize + 1
    const next = runNovelBlock(at(initial, subPos), 'paragraph')
    expect(next.doc.content.content.map((n) => n.type.name)).toEqual(['heading', 'subtitle', 'paragraph'])
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
  })

  it('creates a paragraph below the subtitle when missing', () => {
    const initial = stateOf([
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
      { type: 'subtitle' },
    ])
    const subPos = initial.doc.child(0).nodeSize + 1
    const next = runNovelBlock(at(initial, subPos), 'paragraph')
    expect(next.doc.content.content.map((n) => n.type.name)).toEqual(['heading', 'subtitle', 'paragraph'])
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
  })
})
