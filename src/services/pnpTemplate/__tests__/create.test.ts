import {
  buildFieldXml,
  contentTypeDraftFrom,
  draftFromSchema,
  internalNameFrom,
  newColumnDraft,
  newContentTypeDraft,
  contentTypePreviewXml,
  newContentTypeId,
  uniqueInternalName,
  validateColumn,
  validateContentType,
} from '../create'
import { column, contentType } from '../__fixtures__/fixtures'
import type { ISiteSchema } from '../model'

const TITLE = 'fa564e0f-0c70-4ab9-b863-0177e6ddd247'
const PROJECT = '0x0100AAAABBBBCCCCDDDDEEEEFFFF00001111'

const site = (): ISiteSchema => ({
  siteId: 's',
  siteUrl: '',
  webId: 'w',
  webUrl: '',
  webTitle: '',
  lists: [],
  fields: [
    column(TITLE, 'Title', 'Text', '<Field Type="Text" Name="Title" />', 'Title'),
    column('11111111-0000-0000-0000-000000000001', 'ProjectCode', 'Text', '<Field Type="Text" Name="ProjectCode" />', 'Project code'),
  ],
  contentTypes: [
    contentType('0x01', 'Item', [{ id: TITLE, name: 'Title' }]),
    contentType(PROJECT, 'Project', [
      { id: TITLE, name: 'Title' },
      { id: '11111111-0000-0000-0000-000000000001', name: 'ProjectCode', required: true },
    ]),
  ],
})

describe('columns', () => {
  it('makes internal names from display names', () => {
    expect(internalNameFrom('Project start date')).toBe('ProjectStartDate')
    expect(internalNameFrom('Määräpäivä / due')).toBe('MaarapaivaDue')
    expect(internalNameFrom('2nd reviewer')).toBe('Col2ndReviewer')
    expect(uniqueInternalName('ProjectCode', site())).toBe('ProjectCode2')
  })

  it('builds choice XML with escaped values', () => {
    const d = { ...newColumnDraft(), id: '0f0e0d0c-1111-2222-3333-444455556666', internalName: 'Status', displayName: 'Status & "state"', kind: 'Choice' as const, choices: ['A<B', 'C'], choiceDefault: 'C' }
    expect(buildFieldXml(d)).toBe(
      '<Field ID="{0f0e0d0c-1111-2222-3333-444455556666}" Type="Choice" Name="Status" StaticName="Status" DisplayName="Status &amp; &quot;state&quot;" Group="Custom Columns" Required="FALSE" Format="Dropdown" FillInChoice="FALSE"><CHOICES><CHOICE>A&lt;B</CHOICE><CHOICE>C</CHOICE></CHOICES><Default>C</Default></Field>'
    )
  })

  it('builds type-specific attributes', () => {
    const base = { ...newColumnDraft(), id: '0f0e0d0c-1111-2222-3333-444455556666', internalName: 'X', displayName: 'X' }
    expect(buildFieldXml({ ...base, kind: 'UserMulti', allowGroups: true })).toContain(
      'List="UserInfo" ShowField="ImnName" UserSelectionMode="PeopleAndGroups" UserSelectionScope="0" Mult="TRUE"'
    )
    expect(buildFieldXml({ ...base, kind: 'Currency', min: '0', decimals: '2', currencyLcid: 1035 })).toContain('Min="0" Decimals="2" LCID="1035"')
    expect(buildFieldXml({ ...base, kind: 'DateTime', dateOnly: false, defaultToday: true })).toContain('Format="DateTime"><Default>[today]</Default>')
    expect(buildFieldXml({ ...base, kind: 'Note', richText: true })).toContain('NumLines="6" RichText="TRUE" RichTextMode="FullHtml"')
  })

  it('validates names, IDs and options', () => {
    const d = { ...newColumnDraft(), displayName: 'Code', internalName: 'projectcode', id: '11111111-0000-0000-0000-000000000001', kind: 'Choice' as const, choices: ['A', 'A'] }
    const e = validateColumn(d, site())
    expect(e.internalName).toMatch(/already exists/)
    expect(e.id).toMatch(/already exists/)
    expect(e.choices).toMatch(/only once/)
    expect(validateColumn({ ...newColumnDraft(), displayName: 'Ok', internalName: 'Ok' }, site())).toEqual({})
    expect(validateColumn({ ...newColumnDraft(), displayName: 'Ok', internalName: 'Has space', id: 'nope' }, site())).toMatchObject({
      internalName: expect.any(String),
      id: expect.any(String),
    })
  })

  it('copies a supported column with a new ID and name', () => {
    const d = draftFromSchema(
      '<Field ID="{1}" Type="Choice" DisplayName="Status" Group="Projects" Format="RadioButtons" FillInChoice="TRUE"><CHOICES><CHOICE>Open</CHOICE><CHOICE>Done</CHOICE></CHOICES><Default>Open</Default></Field>',
      site()
    )!
    expect(d).toMatchObject({ kind: 'Choice', displayName: 'Status (copy)', internalName: 'StatusCopy', group: 'Projects', choices: ['Open', 'Done'], choiceFormat: 'RadioButtons', fillIn: true, choiceDefault: 'Open' })
    expect(draftFromSchema('<Field Type="Calculated" DisplayName="C" />', site())).toBeNull()
  })
})

describe('content types', () => {
  it('makes child IDs from the parent ID', () => {
    expect(newContentTypeId('0x0101')).toMatch(/^0x010100[0-9A-F]{32}$/)
  })

  it('validates the ID against the parent', () => {
    const d = { ...newContentTypeDraft('0x01'), name: 'Contract' }
    expect(validateContentType(d, site())).toEqual({})
    expect(validateContentType({ ...d, id: '0x02' + d.id.slice(4) }, site()).id).toMatch(/start with the parent/)
    expect(validateContentType({ ...d, id: '0x0100ABC' }, site()).id).toMatch(/32 hexadecimal/)
    expect(validateContentType({ ...d, id: PROJECT }, site()).id).toMatch(/already exists/)
    expect(validateContentType({ ...d, name: 'project' }, site()).name).toMatch(/already exists/)
    expect(validateContentType({ ...d, name: 'A/B' }, site()).name).toMatch(/not allowed/)
  })

  it("copies a content type's own columns, not the inherited ones", () => {
    const d = contentTypeDraftFrom(site().contentTypes[1], site())
    expect(d.parentId).toBe('0x01')
    expect(d.name).toBe('Project (copy)')
    expect(d.id).not.toBe(PROJECT)
    expect(d.columns).toEqual([{ id: '11111111-0000-0000-0000-000000000001', internalName: 'ProjectCode', title: 'Project code', required: true, hidden: false }])
  })

  it('previews the draft as a PnP content type with inherited and added columns', () => {
    const d = { ...newContentTypeDraft('0x01'), id: '0x0100ABC', name: 'Contract & co', columns: [{ id: '11111111-0000-0000-0000-000000000001', internalName: 'ProjectCode', title: 'Project code', required: true, hidden: false }] }
    expect(contentTypePreviewXml(d, site())).toBe(
      [
        '<pnp:ContentType ID="0x0100ABC" Name="Contract &amp; co" Group="Custom Content Types">',
        '  <pnp:FieldRefs>',
        `    <pnp:FieldRef ID="${TITLE}" Name="Title" />`,
        '    <pnp:FieldRef ID="11111111-0000-0000-0000-000000000001" Name="ProjectCode" Required="true" />',
        '  </pnp:FieldRefs>',
        '</pnp:ContentType>',
      ].join('\n')
    )
  })
})
