import { readFileSync } from 'fs'
import { join } from 'path'
import { validateXML } from 'xmllint-wasm'
import { resolveSelection } from '../dependencies'
import { buildTemplateXml } from '../serialize'
import { orderForTemplate, tokenizeFieldSchema } from '../tokenize'
import { CHILD_CT, schema, TERM_SET_ID, WEB_ID } from '../__fixtures__/fixtures'

const XSD = readFileSync(join(__dirname, 'schema', 'ProvisioningSchema-2022-09.xsd'), 'utf8').replace(/^﻿/, '')

async function expectValid(xml: string) {
  const result = await validateXML({ xml: [{ fileName: 'template.xml', contents: xml }], schema: [XSD] })
  expect(result.errors.map((e) => e.rawMessage)).toEqual([])
  expect(result.valid).toBe(true)
}

function exportAll() {
  const s = schema()
  const selection = resolveSelection(s, s.fields.map((f) => f.id), [CHILD_CT])
  const ctx = {
    webId: WEB_ID,
    lists: s.lists,
    titlesByInternalName: new Map(s.fields.map((f) => [f.internalName, f.title])),
    termSetTokens: new Map([[TERM_SET_ID, '{termsetid:Geography:Regions}']]),
  }
  return buildTemplateXml({
    fieldSchemas: orderForTemplate(selection.fields).map((f) => tokenizeFieldSchema(f, ctx).schemaXml),
    contentTypes: selection.contentTypes,
    generator: 'SP Editor test',
  })
}

describe('buildTemplateXml', () => {
  it('writes a template that is valid against the PnP 2022-09 schema', async () => {
    await expectValid(exportAll())
  }, 30000)

  it('is valid with only columns, and with only content types', async () => {
    const s = schema()
    await expectValid(buildTemplateXml({ fieldSchemas: [s.fields[1].schemaXml], contentTypes: [], generator: 'x' }))
    await expectValid(buildTemplateXml({ fieldSchemas: [], contentTypes: [s.contentTypes[1]], generator: 'x' }))
  }, 30000)

  it('writes content types with field refs and only non-default flags', () => {
    const xml = exportAll()
    expect(xml).toContain('<pnp:FieldRef ID="c0000000-0000-0000-0000-000000000003" Name="Total" Required="true" />')
    expect(xml).not.toContain('Hidden="false"')
  })
})
