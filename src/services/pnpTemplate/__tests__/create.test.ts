import {
  buildFieldXml,
  buildNoteXml,
  checkFormula,
  contentTypeDraftFrom,
  contentTypeEdit,
  contentTypeEditDraft,
  contentTypeEditPreviewXml,
  draftFromSchema,
  editColumnXml,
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
  lists: [{ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', title: 'Projects', url: '/sites/x/Lists/Projects' }],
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
    expect(draftFromSchema('<Field Type="Geolocation" DisplayName="C" />', site())).toBeNull()
  })
})

describe('managed metadata columns', () => {
  const taxonomy = { sspId: '6b66adb0-a79c-4f80-a4ea-35d31543bffd', hiddenListId: 'aaaaaaaa-0000-0000-0000-000000000001', rootWebId: 'bbbbbbbb-0000-0000-0000-000000000001', language: 1035 }
  const base = {
    ...newColumnDraft(),
    id: '0f0e0d0c-1111-2222-3333-444455556666',
    noteId: '0f0e0d0c-1111-2222-3333-777777777777',
    internalName: 'Region',
    displayName: 'Region',
    kind: 'TaxonomyFieldTypeMulti' as const,
    termSetId: 'CCCCCCCC-0000-0000-0000-000000000001',
    allowFillIn: true,
  }

  it('builds the column with term store, term set and note column, like check 9', () => {
    const xml = buildFieldXml(base, [], '', taxonomy)
    expect(xml).toContain('Type="TaxonomyFieldTypeMulti"')
    expect(xml).toContain('ShowField="Term1035" Mult="TRUE" Sortable="FALSE" List="{aaaaaaaa-0000-0000-0000-000000000001}" WebId="{bbbbbbbb-0000-0000-0000-000000000001}"')
    expect(xml).toContain('<Name>SspId</Name><Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">6b66adb0-a79c-4f80-a4ea-35d31543bffd</Value>')
    expect(xml).toContain('<Name>TermSetId</Name><Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">cccccccc-0000-0000-0000-000000000001</Value>')
    expect(xml).toContain('<Name>TextField</Name><Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">{0f0e0d0c-1111-2222-3333-777777777777}</Value>')
    expect(xml).toContain('<Name>Open</Name><Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:boolean" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">true</Value>')
    expect(xml).toMatch(/<Default\/><Customization>.*<\/Customization><\/Field>$/)
    expect(buildNoteXml(base)).toBe(
      '<Field ID="{0f0e0d0c-1111-2222-3333-777777777777}" Type="Note" Name="RegionTaxHTField0" StaticName="RegionTaxHTField0" DisplayName="Region_0" Group="Custom Columns" Hidden="TRUE" CanToggleHidden="TRUE" ShowInViewForms="FALSE" Required="FALSE"/>'
    )
  })

  it('requires a term set and a free note column', () => {
    const s = site()
    s.fields.push(column('44444444-0000-0000-0000-000000000001', 'RegionTaxHTField0', 'Note', '<Field />'))
    const e = validateColumn({ ...base, termSetId: '' }, s)
    expect(e.termSetId).toMatch(/Pick a term set/)
    expect(e.internalName).toMatch(/RegionTaxHTField0 already exists/)
    expect(validateColumn({ ...base, noteId: base.id }, site()).noteId).toMatch(/already exists/)
    expect(validateColumn(base, site())).toEqual({})
  })

  it('copies the term set and options with a new note column', () => {
    const d = draftFromSchema(buildFieldXml(base, [], '', taxonomy), site())!
    expect(d).toMatchObject({ kind: 'TaxonomyFieldTypeMulti', termSetId: 'cccccccc-0000-0000-0000-000000000001', allowFillIn: true, showPath: false })
    expect(d.noteId).not.toBe(base.noteId)
  })
})

describe('lookup columns', () => {
  const LIST = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const base = { ...newColumnDraft(), id: '0f0e0d0c-1111-2222-3333-444455556666', internalName: 'Project', displayName: 'Project' }

  it('builds lookup XML with list, web and show field', () => {
    expect(buildFieldXml({ ...base, kind: 'Lookup', lookupListId: LIST.toUpperCase(), lookupShowField: 'Title' }, [], '11111111-2222-3333-4444-555555555555')).toBe(
      '<Field ID="{0f0e0d0c-1111-2222-3333-444455556666}" Type="Lookup" Name="Project" StaticName="Project" DisplayName="Project" Group="Custom Columns" Required="FALSE" List="{aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee}" WebId="{11111111-2222-3333-4444-555555555555}" ShowField="Title"/>'
    )
    expect(buildFieldXml({ ...base, kind: 'LookupMulti', lookupListId: LIST, lookupShowField: 'Code' })).toContain('ShowField="Code" Mult="TRUE"')
  })

  it('requires a list on this site and a column to show', () => {
    expect(validateColumn({ ...base, kind: 'Lookup' }, site()).lookupListId).toMatch(/Pick the list/)
    expect(validateColumn({ ...base, kind: 'Lookup', lookupListId: '99999999-0000-0000-0000-000000000000' }, site()).lookupListId).toMatch(/isn't on this site/)
    expect(validateColumn({ ...base, kind: 'Lookup', lookupListId: LIST, lookupShowField: '' }, site()).lookupShowField).toMatch(/column to show/)
    expect(validateColumn({ ...base, kind: 'Lookup', lookupListId: LIST }, site())).toEqual({})
  })

  it('copies a lookup, but not a dependent lookup', () => {
    expect(draftFromSchema(`<Field Type="LookupMulti" Mult="TRUE" DisplayName="P" List="{${LIST}}" ShowField="Code" />`, site())).toMatchObject({
      kind: 'LookupMulti',
      lookupListId: LIST,
      lookupShowField: 'Code',
    })
    expect(draftFromSchema(`<Field Type="Lookup" DisplayName="P: Code" List="{${LIST}}" ShowField="Code" FieldRef="{1}" />`, site())).toBeNull()
  })
})

describe('calculated columns', () => {
  const fields = [
    column('22222222-0000-0000-0000-000000000001', 'StartDate', 'DateTime', '<Field />', 'Start date'),
    column('22222222-0000-0000-0000-000000000002', 'Cost', 'Currency', '<Field />', 'Cost'),
    column('22222222-0000-0000-0000-000000000003', 'Notes', 'Note', '<Field />', 'Notes'),
    column('22222222-0000-0000-0000-000000000004', 'Cost2', 'Number', '<Field />', 'Cost'),
  ]

  it('resolves references by display or internal name and adds "="', () => {
    expect(checkFormula('[start date]+7', fields)).toEqual({ formula: '=[Start date]+7', fieldRefs: ['StartDate'], error: undefined, warnings: [] })
    expect(checkFormula('=TEXT([StartDate],"yyyy")&[Start date]', fields)).toMatchObject({
      formula: '=TEXT([Start date],"yyyy")&[Start date]',
      fieldRefs: ['StartDate'],
    })
  })

  it('reports unknown, unusable and ambiguous references', () => {
    expect(checkFormula('=[Nope]', fields).error).toBe('No column called [Nope].')
    expect(checkFormula('=[Notes]', fields).error).toBe('No column called [Notes].') // Note columns can't be used
    expect(checkFormula('=[Cost]*2', fields).error).toBe('More than one column is called [Cost].')
    expect(checkFormula('=[Cost2]*2', fields)).toMatchObject({ formula: '=[Cost]*2', fieldRefs: ['Cost2'] })
  })

  it('explains [Today] and [Me], warns about [ID], and converts semicolon separators', () => {
    expect(checkFormula('=[Today]+1', fields).error).toMatch(/can't be used in a calculated column/)
    expect(checkFormula('=[Me]', fields).error).toMatch(/\[Me\] can't be used/)
    expect(checkFormula('=[ID]&"x"', fields)).toMatchObject({ error: undefined, warnings: [expect.stringMatching(/\[ID\] is empty/)] })
    expect(checkFormula('=IF([Cost2]>1,5;"a;b";ROUND([Cost2];2))', fields).formula).toBe('=IF([Cost]>1.5,"a;b",ROUND([Cost],2))')
    expect(checkFormula('=IF([Cost2]>1,"a","b")', fields).formula).toBe('=IF([Cost]>1,"a","b")')
  })

  it('builds the field XML with result type, formula and field refs', () => {
    const d = { ...newColumnDraft(), id: '0f0e0d0c-1111-2222-3333-444455556666', internalName: 'Due', displayName: 'Due', kind: 'Calculated' as const, required: true, formula: '[Start date]+7', resultType: 'DateTime' as const }
    expect(buildFieldXml(d, fields)).toBe(
      '<Field ID="{0f0e0d0c-1111-2222-3333-444455556666}" Type="Calculated" Name="Due" StaticName="Due" DisplayName="Due" Group="Custom Columns" Required="FALSE" ResultType="DateTime" ReadOnly="TRUE" Format="DateOnly"><Formula>=[Start date]+7</Formula><FieldRefs><FieldRef Name="StartDate"/></FieldRefs></Field>'
    )
  })

  it('copies a calculated column', () => {
    const d = draftFromSchema('<Field Type="Calculated" DisplayName="Total" ResultType="Currency" LCID="1035"><Formula>=[Cost]*2</Formula></Field>', site())!
    expect(d).toMatchObject({ kind: 'Calculated', formula: '=[Cost]*2', resultType: 'Currency', currencyLcid: 1035 })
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

describe('editing a column', () => {
  const CHOICE_XML =
    '<Field ID="{22222222-0000-0000-0000-000000000002}" Type="Choice" Name="Status" StaticName="Status" DisplayName="Status" Group="Custom" ' +
    'Required="FALSE" Format="Dropdown" FillInChoice="FALSE" SourceID="{abc}" Version="3" Indexed="TRUE" CustomFormatter="{}" ColName="nvarchar12">' +
    '<Default>Open</Default><CHOICES><CHOICE>Open</CHOICE><CHOICE>Closed</CHOICE></CHOICES></Field>'

  it('reads the column as it is, keeping its ID and names', () => {
    expect(draftFromSchema(CHOICE_XML, site(), 'edit')).toMatchObject({
      id: '22222222-0000-0000-0000-000000000002',
      internalName: 'Status',
      displayName: 'Status',
      group: 'Custom',
      choices: ['Open', 'Closed'],
      choiceDefault: 'Open',
    })
  })

  it('changes nothing when nothing was edited', () => {
    const d = draftFromSchema(CHOICE_XML, site(), 'edit')!
    const { schemaXml, changes } = editColumnXml(CHOICE_XML, d, site())
    expect(changes).toEqual([])
    expect(schemaXml).toBe(CHOICE_XML)
  })

  it('writes only the edits and keeps everything else SharePoint has', () => {
    const d = { ...draftFromSchema(CHOICE_XML, site(), 'edit')!, displayName: 'State', required: true, choices: ['Open', 'Closed', 'Parked'] }
    const { schemaXml, changes } = editColumnXml(CHOICE_XML, d, site())
    expect(changes.map((c) => c.name)).toEqual(['DisplayName', 'Required', 'CHOICES'])
    expect(changes[2]).toEqual({ name: 'CHOICES', before: 'Open, Closed', after: 'Open, Closed, Parked' })
    for (const kept of ['SourceID="{abc}"', 'Version="3"', 'Indexed="TRUE"', 'CustomFormatter="{}"', 'ColName="nvarchar12"', '<Default>Open</Default>'])
      expect(schemaXml).toContain(kept)
    expect(schemaXml).toContain('DisplayName="State"')
    expect(schemaXml).toContain('<CHOICE>Parked</CHOICE>')
  })

  it('leaves values the form shows differently alone, e.g. a numeric UserSelectionMode', () => {
    const xml = '<Field ID="{33333333-0000-0000-0000-000000000003}" Type="User" Name="Owner" DisplayName="Owner" Group="G" List="UserInfo" ShowField="ImnName" UserSelectionMode="1" UserSelectionScope="0" />'
    const d = { ...draftFromSchema(xml, site(), 'edit')!, description: 'Who owns it' }
    const { schemaXml, changes } = editColumnXml(xml, d, site())
    expect(changes).toEqual([{ name: 'Description', before: '', after: 'Who owns it' }])
    expect(schemaXml).toContain('UserSelectionMode="1"')
  })

  it('changes a lookup\'s shown column but never its list', () => {
    const LIST = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const xml = `<Field ID="{44444444-0000-0000-0000-000000000004}" Type="Lookup" Name="Project" DisplayName="Project" Group="G" List="{${LIST}}" WebId="{w}" ShowField="Title" />`
    const d = { ...draftFromSchema(xml, site(), 'edit')!, lookupShowField: 'Code', lookupListId: '99999999-0000-0000-0000-000000000000' }
    const { schemaXml, changes } = editColumnXml(xml, d, site())
    expect(changes.map((c) => c.name)).toEqual(['ShowField'])
    expect(schemaXml).toContain(`List="{${LIST}}"`)
    expect(validateColumn(d, site(), true)).toEqual({})
  })

  it('updates managed metadata options inside the Customization', () => {
    const base = { ...newColumnDraft(), displayName: 'Region', internalName: 'Region', kind: 'TaxonomyFieldType' as const, termSetId: '55555555-0000-0000-0000-000000000005' }
    const xml = buildFieldXml(base, [], '', { sspId: 'ssp', hiddenListId: 'h', rootWebId: 'r', language: 1033 })
    const d = draftFromSchema(xml, site(), 'edit')!
    expect(d.noteId).toBe(base.noteId)
    const { schemaXml, changes } = editColumnXml(xml, { ...d, allowFillIn: true }, site())
    expect(changes.map((c) => c.name)).toEqual(['Open', 'CreateValuesInEditForm'])
    expect(schemaXml).toContain('<Name>SspId</Name>')
    expect(/<Name>Open<\/Name><Value[^>]*>true<\/Value>/.test(schemaXml)).toBe(true)
  })

  it('does not check the locked internal name and ID when editing', () => {
    const d = { ...draftFromSchema(CHOICE_XML, site(), 'edit')!, internalName: 'Title', id: TITLE }
    expect(validateColumn(d, site(), true)).toEqual({})
    expect(validateColumn({ ...d, displayName: '' }, site(), true).displayName).toBeTruthy()
  })
})

describe('editing a content type', () => {
  const CODE = '11111111-0000-0000-0000-000000000001'
  const CT_LINK = 'c042a256-787d-4a6f-8a8a-cf6ab767f12d'
  const BUDGET = '66666666-0000-0000-0000-000000000006'
  const withSystemLink = () => {
    const s = site()
    s.fields.push(column(BUDGET, 'Budget', 'Number', '<Field />', 'Budget'))
    const project = s.contentTypes[1]
    project.fieldLinks = [{ id: CT_LINK, name: 'ContentType', required: false, hidden: true }, ...project.fieldLinks]
    return { s, project }
  }

  it('lists all columns, inherited ones too, but not the ContentType link', () => {
    const { s, project } = withSystemLink()
    const d = contentTypeEditDraft(project, s)
    expect(d).toMatchObject({ id: PROJECT, name: 'Project', parentId: '0x01' })
    expect(d.columns.map((c) => c.internalName)).toEqual(['Title', 'ProjectCode'])
    expect(d.columns[1]).toMatchObject({ title: 'Project code', required: true })
  })

  it('finds no changes in an untouched draft', () => {
    const { s, project } = withSystemLink()
    const edit = contentTypeEdit(project, contentTypeEditDraft(project, s))
    expect(edit).toEqual({ changes: [], properties: undefined, removed: [], added: [], flags: [], order: undefined })
  })

  it('works out properties, added and removed columns, flags and order', () => {
    const { s, project } = withSystemLink()
    const d = contentTypeEditDraft(project, s)
    d.name = 'Project 2'
    d.columns = [
      { id: BUDGET, internalName: 'Budget', title: 'Budget', required: true, hidden: false },
      { ...d.columns[0], hidden: true },
    ]
    const edit = contentTypeEdit(project, d)
    expect(edit.changes).toEqual(['Name: "Project" → "Project 2"', 'Remove column ProjectCode', 'Add column Budget (required)', 'Title: hidden', 'New column order'])
    expect(edit.properties).toEqual({ name: 'Project 2', description: '', group: project.group })
    expect(edit.removed).toEqual([CODE])
    expect(edit.added).toEqual([BUDGET])
    expect(edit.flags).toEqual([
      { id: BUDGET, required: true, hidden: false },
      { id: TITLE, required: false, hidden: true },
    ])
    expect(edit.order).toEqual(['ContentType', 'Budget', 'Title'])
  })

  it('needs no reorder when a column is only added at the end', () => {
    const { s, project } = withSystemLink()
    const d = contentTypeEditDraft(project, s)
    d.columns = [...d.columns, { id: BUDGET, internalName: 'Budget', title: 'Budget', required: false, hidden: false }]
    const edit = contentTypeEdit(project, d)
    expect(edit.changes).toEqual(['Add column Budget'])
    expect(edit.flags).toEqual([])
    expect(edit.order).toBeUndefined()
  })

  it('allows its own name, and previews the result with the ContentType link kept', () => {
    const { s, project } = withSystemLink()
    const d = contentTypeEditDraft(project, s)
    expect(validateContentType(d, s, project.id)).toEqual({})
    expect(validateContentType({ ...d, name: 'Item' }, s, project.id).name).toMatch(/already exists/)
    const xml = contentTypeEditPreviewXml(project, { ...d, columns: d.columns.slice(1) })
    expect(xml).toContain('Name="ContentType"')
    expect(xml).toContain('Name="ProjectCode"')
    expect(xml).not.toContain('Name="Title"')
  })
})
