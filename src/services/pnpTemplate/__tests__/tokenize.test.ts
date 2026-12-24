import { orderForTemplate, tokenizeFieldSchema } from '../tokenize'
import { cost, costCenter, LIST_ID, noteField, project, region, schema, TERM_SET_ID, total, WEB_ID } from '../__fixtures__/fixtures'

const ctx = () => {
  const s = schema()
  return {
    webId: WEB_ID,
    lists: s.lists,
    titlesByInternalName: new Map(s.fields.map((f) => [f.internalName, f.title])),
    termSetTokens: new Map([[TERM_SET_ID, '{termsetid:Geography:Regions}']]),
  }
}

describe('tokenizeFieldSchema', () => {
  it('removes Version', () => {
    const { schemaXml } = tokenizeFieldSchema(cost, ctx())
    expect(schemaXml).not.toContain('Version=')
    expect(schemaXml).toContain('ID="{c0000000-0000-0000-0000-000000000001}"')
  })

  it('turns lookup list and web IDs into tokens, escaping the list title', () => {
    const { schemaXml } = tokenizeFieldSchema(project, ctx())
    expect(schemaXml).toContain('List="{{listid:Projects &amp; Programs}}"')
    expect(schemaXml).toContain('WebId="{siteid}"')
    expect(schemaXml).toContain('SourceID="{{siteid}}"')
    expect(schemaXml).not.toContain(LIST_ID)
    expect(schemaXml).not.toContain(WEB_ID)
  })

  it('tokenizes term store and term set', () => {
    const { schemaXml, warnings } = tokenizeFieldSchema(region, ctx())
    expect(schemaXml).toContain('>{sitecollectiontermstoreid}</Value>')
    expect(schemaXml).toContain('>{termsetid:Geography:Regions}</Value>')
    expect(warnings).toEqual([])
  })

  it('keeps an unknown term set ID and warns', () => {
    const c = ctx()
    c.termSetTokens.clear()
    const { schemaXml, warnings } = tokenizeFieldSchema(region, c)
    expect(schemaXml).toContain(TERM_SET_ID)
    expect(warnings).toHaveLength(1)
  })

  it('replaces whole internal names in formulas only, and removes FieldRefs', () => {
    const { schemaXml } = tokenizeFieldSchema(total, ctx())
    expect(schemaXml).toContain('<Formula>=[Cost]*2&amp;[Cost Center]</Formula>')
    expect(schemaXml).not.toContain('<FieldRefs>')
  })

  it('leaves columns without lookups or formulas otherwise unchanged', () => {
    const { schemaXml } = tokenizeFieldSchema(costCenter, ctx())
    // Re-serialized by the XML serializer, which writes "/>" without the space.
    expect(schemaXml).toBe(costCenter.schemaXml.replace(' />', '/>'))
  })
})

describe('orderForTemplate', () => {
  it('puts taxonomy note columns first and calculated columns last', () => {
    const ordered = orderForTemplate([total, region, cost, noteField])
    expect(ordered.map((f) => f.internalName)).toEqual(['Region_0', 'Region', 'Cost', 'Total'])
  })
})
