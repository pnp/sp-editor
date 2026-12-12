import { parentContentTypeId, resolveSelection } from '../dependencies'
import { CHILD_CT, cost, costCenter, noteField, project, PROJECT_CT, region, schema, title, total } from '../__fixtures__/fixtures'

describe('resolveSelection', () => {
  it('adds a content type’s custom parent and custom columns, never built-in ones', () => {
    const r = resolveSelection(schema(), [], [CHILD_CT])
    expect(r.contentTypes.map((c) => c.id)).toEqual([PROJECT_CT, CHILD_CT])
    const ids = r.fields.map((f) => f.id)
    expect(ids).toContain(project.id)
    expect(ids).toContain(total.id)
    expect(ids).toContain(region.id)
    expect(ids).not.toContain(title.id)
    expect(r.added.find((a) => a.id === PROJECT_CT)?.reason).toBe('parent of "Project Child"')
  })

  it('adds the note column of a managed metadata column', () => {
    const r = resolveSelection(schema(), [region.id], [])
    expect(r.fields.map((f) => f.id)).toEqual(expect.arrayContaining([region.id, noteField.id]))
  })

  it('adds the columns a calculated formula uses', () => {
    const r = resolveSelection(schema(), [total.id], [])
    expect(r.fields.map((f) => f.id)).toEqual(expect.arrayContaining([total.id, cost.id, costCenter.id]))
  })

  it('warns that a lookup needs its list on the target', () => {
    const r = resolveSelection(schema(), [project.id], [])
    expect(r.warnings.join(' ')).toContain('"Projects & Programs"')
  })

  it('does not warn about built-in parents such as Item', () => {
    const r = resolveSelection(schema(), [], [PROJECT_CT])
    expect(r.warnings.filter((w) => w.includes('parent'))).toEqual([])
  })

  it('exports a built-in column only when it is picked', () => {
    const r = resolveSelection(schema(), [title.id], [])
    expect(r.fields.map((f) => f.id)).toEqual([title.id])
    expect(r.added).toEqual([])
  })
})

describe('parentContentTypeId', () => {
  it('strips a 00+GUID segment or two hex digits', () => {
    expect(parentContentTypeId(CHILD_CT)).toBe(PROJECT_CT)
    expect(parentContentTypeId(PROJECT_CT)).toBe('0x01')
    expect(parentContentTypeId('0x0101')).toBe('0x01')
    expect(parentContentTypeId('0x01')).toBe('')
  })
})
