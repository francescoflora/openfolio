import { describe, expect, it } from 'vitest'
import { DEFAULT_PAGE_SIZE, normalizePageSize, pageGeometry } from './pageSize'

describe('pageSize', () => {
  it('defaults to US Letter', () => {
    expect(DEFAULT_PAGE_SIZE).toBe('letter')
    expect(normalizePageSize(undefined)).toBe('letter')
    expect(normalizePageSize('unknown')).toBe('letter')
    expect(normalizePageSize('a4')).toBe('a4')
  })

  it('derives US Letter geometry with 1in margins', () => {
    const page = pageGeometry('letter')
    expect(page.cssSize).toBe('letter')
    expect(page.widthIn).toBeCloseTo(8.5)
    expect(page.heightIn).toBeCloseTo(11)
    expect(page.contentHeightIn).toBeCloseTo(9)
    expect(page.contentHeightPx).toBeCloseTo(864)
    expect(page.widthTwip).toBe(12240)
    expect(page.heightTwip).toBe(15840)
  })

  it('derives A4 geometry with 1in margins', () => {
    const page = pageGeometry('a4')
    expect(page.cssSize).toBe('A4')
    expect(page.widthIn).toBeCloseTo(8.2677, 3)
    expect(page.heightIn).toBeCloseTo(11.6929, 3)
    expect(page.contentHeightPx).toBeCloseTo((297 / 25.4 - 2) * 96)
    expect(page.widthTwip).toBe(11906)
    expect(page.heightTwip).toBe(16838)
  })
})
