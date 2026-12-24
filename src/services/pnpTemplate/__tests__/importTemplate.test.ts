import { resolveSelection } from '../dependencies'
import { applyPlan, buildPlan, directParentId, parseTemplate, readImportContext, resolveTokens } from '../importTemplate'
import type { ISiteSchema } from '../model'
import { buildTemplateXml } from '../serialize'
import { orderForTemplate, tokenizeFieldSchema } from '../tokenize'
import type { ISpRequest, ISpResponse } from '../transport'
import { CHILD_CT, column, contentType, cost, PROJECT_CT, schema, TERM_SET_ID, title, WEB_ID } from '../__fixtures__/fixtures'

/** The fixture site exported with the real export code. */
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

const TARGET_WEB = 'dddddddd-0000-0000-0000-000000000001'
const TARGET_LIST = 'dddddddd-0000-0000-0000-000000000002'
const TARGET_SET = 'dddddddd-0000-0000-0000-000000000003'
const TARGET_STORE = 'dddddddd-0000-0000-0000-000000000004'
const HIDDEN_LIST = 'dddddddd-0000-0000-0000-000000000005'

function target(): ISiteSchema {
  return {
    siteId: 'dddddddd-0000-0000-0000-00000000000a',
    siteUrl: 'https://contoso.sharepoint.com/sites/target',
    webId: TARGET_WEB,
    webUrl: 'https://contoso.sharepoint.com/sites/target',
    webTitle: 'Target',
    fields: [title],
    contentTypes: [contentType('0x01', 'Item', [{ id: title.id, name: 'Title' }])],
    lists: [{ id: TARGET_LIST, title: 'Projects & Programs', url: '/sites/target/Lists/Projects' }],
  }
}

/** A fake SharePoint answering the term store reads. */
const fakeRun = (log: ISpRequest[] = [], fail?: (r: ISpRequest) => boolean) => async (requests: ISpRequest[], stopOnError = true) => {
  const results: ISpResponse[] = []
  for (const r of requests) {
    log.push(r)
    const ok = !fail?.(r)
    let data: any = {}
    if (r.url.startsWith('_api/v2.1/termStore?')) data = { id: TARGET_STORE }
    else if (r.url.includes('TaxonomyHiddenList')) data = { Id: HIDDEN_LIST }
    else if (r.url.startsWith('_api/site/rootweb')) data = { Id: TARGET_WEB }
    else if (r.url.startsWith('_api/web?')) data = { Language: 1035 }
    else if (r.url === '_api/v2.1/termStore/groups') data = { value: [{ id: 'g1', displayName: 'Geography', scope: 'global' }, { id: 'g2', displayName: 'Site Collection - x', scope: 'siteCollection' }] }
    else if (r.url.endsWith('/groups/g1/sets')) data = { value: [{ id: TARGET_SET, localizedNames: [{ name: 'Alueet', languageTag: 'fi-FI' }, { name: 'Regions', languageTag: 'en-US' }] }] }
    else if (r.url.endsWith('/groups/g2/sets')) data = { value: [] }
    results.push({ label: r.label, ok, status: ok ? 200 : 500, data, error: ok ? undefined : 'Boom' })
    if (!ok && stopOnError) break
  }
  return results
}

async function plan(site = target(), excluded = new Set<string>()) {
  const template = parseTemplate(exportAll())
  const { ctx } = await readImportContext(fakeRun(), site, template)
  return { template, ctx, items: buildPlan(template, site, ctx, excluded) }
}

const byName = (items: { name: string }[], name: string) => items.find((i) => i.name === name) as any

describe('import', () => {
  it('reads our own export back', () => {
    const t = parseTemplate(exportAll())
    expect(t.columns.map((c) => c.internalName).sort()).toEqual(['Cost', 'CostCenter', 'ProjectLookup', 'Region', 'Region_0', 'Title', 'Total'])
    expect(t.contentTypes.map((c) => c.id)).toEqual([PROJECT_CT, CHILD_CT])
    expect(t.skipped).toEqual([])
  })

  it('lists template parts it skips and rejects non-templates', () => {
    const t = parseTemplate(
      '<pnp:Provisioning xmlns:pnp="http://schemas.dev.office.com/PnP/2022/09/ProvisioningSchema"><pnp:Templates><pnp:ProvisioningTemplate ID="x"><pnp:Lists /><pnp:Navigation /></pnp:ProvisioningTemplate></pnp:Templates></pnp:Provisioning>'
    )
    expect(t.skipped).toEqual(['Lists', 'Navigation'])
    expect(() => parseTemplate('<root />')).toThrow(/No <pnp:ProvisioningTemplate>/)
    expect(() => parseTemplate('not xml')).toThrow(/isn't valid XML/)
  })

  it('fills in tokens, nested ones first, and reports unknown ones', async () => {
    const { ctx } = await plan()
    expect(resolveTokens('WebId="{{siteid}}" List="{listid:Projects &amp; Programs}"', ctx).text).toBe(`WebId="{${TARGET_WEB}}" List="${TARGET_LIST}"`)
    expect(resolveTokens('{termsetid:Geography:Alueet}', ctx).text).toBe(TARGET_SET)
    expect(resolveTokens('{termsetid:{sitecollectiontermgroupname}:Nope}', ctx).missing).toEqual(['the term set "Nope" in group "Site Collection - x"'])
    expect(resolveTokens('{whatever}', ctx).missing[0]).toMatch(/doesn't know/)
    expect(resolveTokens('{8553196d-ec8d-4564-9861-3dbe931050c8} {"elmType":"div"}', ctx).text).toBe('{8553196d-ec8d-4564-9861-3dbe931050c8} {"elmType":"div"}')
  })

  it('plans creates in dependency order, with this site’s IDs filled in', async () => {
    const { items } = await plan()
    expect(items.map((i) => `${i.action} ${i.detail}`)).toEqual([
      'create Region_0',
      'exists Title',
      'create Cost',
      'create CostCenter',
      'create ProjectLookup',
      'create Region',
      'create Total',
      `create ${PROJECT_CT}`,
      `create ${CHILD_CT}`,
    ])
    const region = byName(items, 'Region').schemaXml
    expect(region).toContain(`List="{${HIDDEN_LIST}}" WebId="{${TARGET_WEB}}"`)
    expect(region).toContain(`>${TARGET_STORE}<`)
    expect(region).toContain(`>${TARGET_SET}<`)
    expect(byName(items, 'Project').schemaXml).toContain(`List="{${TARGET_LIST}}"`)
  })

  it('blocks what depends on unticked or missing things', async () => {
    const unticked = (await plan(target(), new Set([`column:${cost.id}`]))).items
    expect(byName(unticked, 'Total')).toMatchObject({ action: 'blocked', reason: expect.stringMatching(/\[Cost\]/) })
    expect(byName(unticked, 'Project')).toMatchObject({ action: 'create' }) // the lookup column
    expect(unticked.find((i) => i.id === PROJECT_CT)).toMatchObject({ action: 'blocked', reason: expect.stringMatching(/Total/) })
    expect(unticked.find((i) => i.id === CHILD_CT)).toMatchObject({ action: 'blocked', reason: 'Its parent "Project" won\'t be created (it\'s unticked or blocked).' })

    const noList = (await plan({ ...target(), lists: [] })).items
    expect(byName(noList, 'Project')).toMatchObject({ action: 'blocked', reason: expect.stringMatching(/the list "Projects & Programs"/) })
  })

  it('reports internal name and content type name conflicts', async () => {
    const site = target()
    site.fields.push(column('eeeeeeee-0000-0000-0000-000000000001', 'Cost', 'Number', '<Field />', 'Other cost'))
    site.contentTypes.push(contentType('0x0100EEEE', 'Project'))
    const { items } = await plan(site)
    expect(items.find((i) => i.id === cost.id)).toMatchObject({ action: 'conflict', reason: expect.stringMatching(/Other cost/) })
    expect(items.find((i) => i.id === PROJECT_CT)).toMatchObject({ action: 'conflict' })
  })

  it('applies in order and skips what depends on a failure', async () => {
    const { items } = await plan()
    const log: ISpRequest[] = []
    const failCost = (r: ISpRequest) => !!r.body?.includes('Name=\\"Cost\\"')
    const progress: string[] = []
    const counts = await applyPlan(fakeRun(log, failCost), target(), items, (key, status) => status !== 'running' && progress.push(`${status} ${key}`))
    expect(counts).toEqual({ done: 4, failed: 1, skipped: 3 })
    expect(progress).toEqual([
      'done column:c0000000-0000-0000-0000-000000000006',
      'failed column:c0000000-0000-0000-0000-000000000001',
      'done column:c0000000-0000-0000-0000-000000000002',
      'done column:c0000000-0000-0000-0000-000000000004',
      'done column:c0000000-0000-0000-0000-000000000005',
      'skipped column:c0000000-0000-0000-0000-000000000003',
      `skipped contentType:${PROJECT_CT}`,
      `skipped contentType:${CHILD_CT}`,
    ])
  })

  it('fills in {parameter:Key} from the file, as in templates using PnP parameters', async () => {
    const xml = `<?xml version="1.0"?>
<pnp:Provisioning xmlns:pnp="http://schemas.dev.office.com/PnP/2021/03/ProvisioningSchema">
  <pnp:Preferences Generator="Fresh">
    <pnp:Parameters>
      <pnp:Parameter Key="SubjectFieldName">Subject &amp; "title"</pnp:Parameter>
      <pnp:Parameter Key="TemplateFieldName">Template</pnp:Parameter>
    </pnp:Parameters>
  </pnp:Preferences>
  <pnp:Templates ID="C">
    <pnp:ProvisioningTemplate ID="T" Version="1" BaseSiteTemplate="SITEPAGEPUBLISHING#0" Scope="RootSite">
      <pnp:SiteFields>
        <Field ID="{f838b4cd-c06e-42a6-b0db-d9a007558cf8}" Type="Text" Name="CandC_Subject" DisplayName="{parameter:SubjectFieldName}" Required="TRUE" MaxLength="250" Group="Fresh Columns" SourceID="{4ca9bab2-2aca-4fd9-9657-56a4c58137fc}" StaticName="CandC_Subject" CustomFormatter=""></Field>
        <Field ID="{4b5de52e-76f7-4c37-9724-51337c2e2543}" Type="Choice" Name="CandC_Template" DisplayName="{parameter:TemplateFieldName}" Group="Fresh Columns" StaticName="CandC_Template">
          <Default>Justify</Default>
          <CHOICES><CHOICE>Justify</CHOICE><CHOICE>Cards</CHOICE></CHOICES>
        </Field>
        <Field ID="{8ea12de2-f366-1313-972a-4efa21e39299}" Type="Text" Name="CandC_LinkText" DisplayName="{parameter:Missing}" Group="Fresh Columns" StaticName="CandC_LinkText"></Field>
      </pnp:SiteFields>
    </pnp:ProvisioningTemplate>
  </pnp:Templates>
</pnp:Provisioning>`
    const template = parseTemplate(xml)
    const { ctx } = await readImportContext(fakeRun(), target(), template)
    const items = buildPlan(template, target(), ctx)
    expect(items.map((i) => i.action)).toEqual(['create', 'create', 'blocked'])
    expect(items[0].schemaXml).toContain('DisplayName="Subject &amp; &quot;title&quot;"')
    expect(items[1].schemaXml).toContain('DisplayName="Template"')
    expect(items.map((i) => i.name)).toEqual(['Subject & "title"', 'Template', '{parameter:Missing}'])
    expect(items[2].reason).toMatch(/parameter "Missing"/)
    // Columns already on the site get their names filled in too.
    const site = { ...target(), fields: [...target().fields, column('f838b4cd-c06e-42a6-b0db-d9a007558cf8', 'CandC_Subject', 'Text', '<Field/>')] }
    const again = buildPlan(template, site, (await readImportContext(fakeRun(), site, template)).ctx)
    expect(again[0].action).toBe('exists')
    expect(again[0].name).toBe('Subject & "title"')
  })
  it('fills in a list ID named by a parameter, {{listid:{parameter:Key}}}, for lookups', async () => {
    const field = (id: string, name: string, param: string, listParam: string) =>
      `<Field ID="{${id}}" Name="${name}" StaticName="${name}" DisplayName="{parameter:${param}}" List="{{listid:{parameter:${listParam}}}}" WebId="{siteid}" SourceID="{siteid}" Type="Lookup" Required="TRUE" EnforceUniqueValues="FALSE" ShowField="ID" Group="Fresh Columns" Indexed="TRUE" CustomFormatter="" AllowDeletion="TRUE" />`
    const xml = `<?xml version="1.0"?>
<pnp:Provisioning xmlns:pnp="http://schemas.dev.office.com/PnP/2021/03/ProvisioningSchema">
  <pnp:Preferences Author="Fresh team" Version="5.6" Generator="Fresh">
    <pnp:Parameters>
      <pnp:Parameter Key="NewsletterFieldName">Newsletter</pnp:Parameter>
      <pnp:Parameter Key="NewsletterItemFieldName">Newsletter item</pnp:Parameter>
      <pnp:Parameter Key="NewslettersListTitle">Newsletters</pnp:Parameter>
      <pnp:Parameter Key="NewsletterItemsListTitle">Projects &amp; Programs</pnp:Parameter>
    </pnp:Parameters>
  </pnp:Preferences>
  <pnp:Templates ID="C">
    <pnp:ProvisioningTemplate ID="T" Version="1" BaseSiteTemplate="SITEPAGEPUBLISHING#0" Scope="RootSite">
      <pnp:SiteFields>
        ${field('3257ad3e-f894-4b79-a83d-91ad7ad955bf', 'CandC_Newsletter', 'NewsletterFieldName', 'NewslettersListTitle')}
        ${field('93982b63-8523-4d25-b341-60eb381a596d', 'CandC_NewsletterItem', 'NewsletterItemFieldName', 'NewsletterItemsListTitle')}
      </pnp:SiteFields>
    </pnp:ProvisioningTemplate>
  </pnp:Templates>
</pnp:Provisioning>`
    const template = parseTemplate(xml)
    const { ctx } = await readImportContext(fakeRun(), target(), template)
    const items = buildPlan(template, target(), ctx)
    // The Newsletters list isn't on the target site; "Projects & Programs" is.
    expect(items.map((i) => i.action)).toEqual(['blocked', 'create'])
    expect(items[0].reason).toMatch(/list "Newsletters"/)
    expect(items[1].name).toBe('Newsletter item')
    expect(items[1].schemaXml).toContain(`List="{${TARGET_LIST}}"`)
    expect(items[1].schemaXml).toContain(`WebId="${TARGET_WEB}"`)
  })
  it('takes the direct parent from the content type ID', async () => {
    expect(directParentId('0x0100784CFDE939ED364EAE4F7A9DD7249908')).toBe('0X01')
    expect(directParentId('0x01010200177B1B39451D0B47987261501A1948D6')).toBe('0X010102')
    expect(directParentId('0x0101')).toBe('0X01')
    expect(directParentId('0x01')).toBeUndefined()
    const xml = `<pnp:Provisioning xmlns:pnp="http://schemas.dev.office.com/PnP/2022/09/ProvisioningSchema"><pnp:Templates><pnp:ProvisioningTemplate ID="T"><pnp:ContentTypes>
      <pnp:ContentType ID="0x01010200177B1B39451D0B47987261501A1948D6" Name="Fresh Newsletter Image" Group="Fresh"><pnp:FieldRefs /></pnp:ContentType>
    </pnp:ContentTypes></pnp:ProvisioningTemplate></pnp:Templates></pnp:Provisioning>`
    const template = parseTemplate(xml)
    const site = { ...target(), contentTypes: [...target().contentTypes, contentType('0x0101', 'Document', [])] }
    const { ctx } = await readImportContext(fakeRun(), site, template)
    // Without the Image content type, Document is an ancestor but not the parent.
    const [item] = buildPlan(template, site, ctx)
    expect(item.action).toBe('blocked')
    expect(item.reason).toMatch(/0x010102 /)
    const withImage = { ...site, contentTypes: [...site.contentTypes, contentType('0x010102', 'Image', [])] }
    const [ok] = buildPlan(template, withImage, (await readImportContext(fakeRun(), withImage, template)).ctx)
    expect(ok.action).toBe('create')
    expect(ok.parentId).toBe('0X010102')
  })
})
