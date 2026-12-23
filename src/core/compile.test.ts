import { describe, expect, it } from 'vitest'
import { compileHtml, compileMarkdown, compileText, compileUnits } from './compile'
import type { Project } from './types'
import type { SceneDoc } from './json'

const scene = (text: string): SceneDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})

const screenplayScene = (text: string): SceneDoc => ({
  type: 'doc',
  content: [
    { type: 'scene_heading', content: [{ type: 'text', text: 'INT. SALONE - GIORNO' }] },
    { type: 'action', content: [{ type: 'text', text }] },
  ],
})

const project: Project = {
  id: 'p1',
  version: 1,
  title: 'Prova',
  mode: 'novel',
  author: 'Io',
  binder: [
    {
      id: 'f1',
      title: 'Capitolo 1',
      kind: 'folder',
      metadata: {},
      children: [
        { id: 's1', title: 'Scena 1', kind: 'scene', metadata: {} },
        { id: 's2', title: 'Scena 2', kind: 'scene', metadata: {} },
      ],
    },
  ],
  snapshots: {},
  settings: { fontFamily: 'x', fontSizePt: 12, author: '' },
  createdAt: '',
  modifiedAt: '',
}

const scenes: Record<string, SceneDoc> = { s1: scene('Ciao mondo'), s2: scene('Buonanotte') }

describe('compile', () => {
  it('walks the binder into ordered units', () => {
    const units = compileUnits(project, scenes)
    expect(units.map((u) => u.kind)).toEqual(['heading', 'scene', 'scene'])
    expect(units[0]).toMatchObject({ level: 0, text: 'Capitolo 1' })
  })

  it('compiles markdown with chapter headings', () => {
    const md = compileMarkdown(project, scenes)
    expect(md).toContain('## Capitolo 1')
    expect(md).toContain('Ciao mondo')
    expect(md).toContain('Buonanotte')
  })

  it('compiles plain text in order', () => {
    const txt = compileText(project, scenes)
    expect(txt.indexOf('Ciao mondo')).toBeLessThan(txt.indexOf('Buonanotte'))
  })

  it('omits empty novel subtitles and exports non-empty ones', () => {
    const emptySubtitle: SceneDoc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
        { type: 'subtitle' },
        { type: 'paragraph', content: [{ type: 'text', text: 'Ciao mondo' }] },
      ],
    }
    const emptyHtml = compileHtml(project, { s1: emptySubtitle, s2: scenes.s2! }, true)
    expect(emptyHtml).not.toContain('<p class="novel-subtitle">')

    const withSubtitle: SceneDoc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'CAPITOLO 1' }] },
        { type: 'subtitle', content: [{ type: 'text', text: 'Sotto il cielo' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Ciao mondo' }] },
      ],
    }
    const docs = { s1: withSubtitle, s2: scenes.s2! }
    const html = compileHtml(project, docs, true)
    expect(html).toContain('<p class="novel-subtitle">Sotto il cielo</p>')
    expect(compileMarkdown(project, docs)).toContain('*Sotto il cielo*')
    expect(compileText(project, docs)).toContain('Sotto il cielo')
  })

  it('compiles screenplay html with section heading', () => {
    const spProject: Project = {
      ...project,
      mode: 'screenplay',
      binder: [
        {
          id: 'sec1',
          title: 'Atto I',
          kind: 'folder',
          metadata: {},
          children: [{ id: 'sc1', title: 'Scena 1', kind: 'scene', metadata: {} }],
        },
      ],
    }
    const spScenes: Record<string, SceneDoc> = {
      sc1: screenplayScene('Inizio scena.'),
    }
    const html = compileHtml(spProject, spScenes, false)
    expect(html).toContain('el-section_heading')
    expect(html).toContain('ATTO I')
    expect(html).toContain('INT. SALONE - GIORNO')
  })

  it('compiles title page with title, author and contact info', () => {
    const tpProject: Project = {
      ...project,
      title: 'Il Mio Film',
      settings: {
        fontFamily: 'Courier Prime',
        fontSizePt: 12,
        author: 'Mario Rossi',
        titlePage: {
          title: 'Il Mio Film',
          author: 'Mario Rossi',
          contact: 'mario@example.com\n+39 123 456789',
        },
      },
    }
    const html = compileHtml(tpProject, scenes, true)
    expect(html).toContain('class="title-page"')
    expect(html).toContain('Il Mio Film')
    expect(html).toContain('Mario Rossi')
    expect(html).toContain('mario@example.com')
    expect(html).toContain('+39 123 456789')
  })

  it('compiles novel mode with each scene in a .scene container for page breaks', () => {
    const html = compileHtml(project, scenes, true)
    expect(html).toContain('class="scene novel-scene"')
    const sceneMatches = html.match(/class="scene novel-scene"/g)
    expect(sceneMatches?.length).toBe(2)
  })

  it('compiles screenplay mode with each scene in a .scene.script-page container for page breaks', () => {
    const spProject: Project = {
      ...project,
      mode: 'screenplay',
      binder: [
        { id: 'sc1', title: 'Scena 1', kind: 'scene', metadata: {} },
        { id: 'sc2', title: 'Scena 2', kind: 'scene', metadata: {} },
      ],
    }
    const spScenes: Record<string, SceneDoc> = {
      sc1: screenplayScene('Scena uno.'),
      sc2: screenplayScene('Scena due.'),
    }
    const html = compileHtml(spProject, spScenes, true)
    const sceneMatches = html.match(/class="scene script-page"/g)
    expect(sceneMatches?.length).toBe(2)
  })

  it('includes footer page counter and title-page rules when compiled for print', () => {
    const htmlPrint = compileHtml(project, scenes, true)
    expect(htmlPrint).toContain('@bottom-center')
    expect(htmlPrint).toContain('counter(page)')
    expect(htmlPrint).toContain('@page title-page')

    const htmlScreen = compileHtml(project, scenes, false)
    expect(htmlScreen).not.toContain('@bottom-center')
  })

  it('uses US Letter by default and switches the print page size when set to A4', () => {
    expect(compileHtml(project, scenes, true)).toContain('size: letter;')
    const a4Project: Project = {
      ...project,
      settings: { ...project.settings, pageSize: 'a4' },
    }
    const html = compileHtml(a4Project, scenes, true)
    expect(html).toContain('size: A4;')
    expect(html).not.toContain('size: letter;')
  })
})
