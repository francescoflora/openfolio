import { describe, expect, it } from 'vitest'
import { NOVEL_LAYOUT, fontKind, novelPdfLayout, resolvedElementFont } from './layoutSpec'
import type { Project } from './types'

const baseProject: Project = {
  id: 'p',
  version: 1,
  title: 'Test',
  mode: 'novel',
  author: '',
  binder: [],
  snapshots: {},
  settings: { fontFamily: 'Georgia', fontSizePt: 12, author: '' },
  createdAt: '',
  modifiedAt: '',
}

describe('layoutSpec', () => {
  it('maps font stacks to native PDF font kinds', () => {
    expect(fontKind("'Courier Prime', 'Courier New', monospace")).toBe('courier')
    expect(fontKind("'Inter', sans-serif")).toBe('helvetica')
    expect(fontKind("'EB Garamond', Georgia, serif")).toBe('times')
  })

  it('mirrors the editor default fonts for novel elements', () => {
    expect(resolvedElementFont(baseProject, 'heading')).toContain('EB Garamond')
    expect(resolvedElementFont(baseProject, 'paragraph')).toContain('Courier Prime')
  })

  it('prefers explicit element fonts over editor defaults', () => {
    const custom: Project = {
      ...baseProject,
      settings: { ...baseProject.settings, elementFonts: { paragraph: "'Lora', Georgia, serif" } },
    }
    expect(resolvedElementFont(custom, 'paragraph')).toContain('Lora')
  })

  it('builds the novel PDF layout from the shared editor values', () => {
    const layout = novelPdfLayout(baseProject)
    expect(layout.heading_font_pt).toBe(NOVEL_LAYOUT.headingFontPt)
    expect(layout.body_font_pt).toBe(NOVEL_LAYOUT.bodyFontPt)
    expect(layout.body_line_height).toBe(NOVEL_LAYOUT.bodyLineHeight)
    expect(layout.heading_font).toBe('times')
    expect(layout.paragraph_font).toBe('courier')
  })
})
