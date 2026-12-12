/**
 * Phase 0: checks, on a real site, that every SharePoint call the fields / content
 * types / lists feature depends on works from SP Editor (the browser, as the signed-in
 * user). Each check creates its own test objects (prefixed "SPETest"); everything
 * created is deleted at the end, also when a check fails.
 */
import * as csom from './csom'
import type { ISpRequest, ISpResponse, RunRequests } from './transport'

export interface ICheckResult {
  key: string
  title: string
  status: 'pass' | 'fail' | 'skipped'
  detail: string
}

export const CHECKS: { key: string; title: string }[] = [
  { key: 'createField', title: 'Create site columns from XML, keeping ID and internal name (REST CreateFieldAsXml)' },
  { key: 'createCt', title: 'Create a content type with a fixed ID (CSOM ContentTypes.Add)' },
  { key: 'fieldLinks', title: 'Add columns to the content type and reorder them (CSOM FieldLinks.Add / Reorder)' },
  { key: 'createList', title: 'Create a list with a fixed URL (CSOM Lists.Add)' },
  { key: 'ctOrder', title: 'Set the default content type and New menu order (REST RootFolder.UniqueContentTypeOrder)' },
  { key: 'pushChanges', title: 'Update a site column and push the change to lists (CSOM UpdateAndPushChanges)' },
  { key: 'viewXml', title: "Set a view's full XML (REST ListViewXml)" },
  { key: 'termStore', title: 'Read term store and term sets with the SharePoint sign-in (REST /_api/v2.1/termStore)' },
  {
    key: 'taxonomy',
    title: 'Create a managed metadata column linked to a term set, and add it to a list (REST CreateFieldAsXml, CSOM Fields.Add)',
  },
]

const newGuid = () => crypto.randomUUID()
const sameGuid = (a?: string, b?: string) =>
  !!a && !!b && a.replace(/[{}]/g, '').toLowerCase() === b.replace(/[{}]/g, '').toLowerCase()

class CheckFailed extends Error {}

/** Runs requests and throws CheckFailed with the first error, so a check can just await it. */
async function must(run: RunRequests, requests: ISpRequest[]): Promise<ISpResponse[]> {
  const results = await run(requests, true)
  const failed = results.find((r) => !r.ok)
  if (failed || results.length < requests.length) {
    throw new CheckFailed(`${failed?.label ?? 'request'}: ${failed?.error ?? 'did not run'}`)
  }
  return results
}

export async function runCompatibilityChecks(
  run: RunRequests,
  onProgress: (results: ICheckResult[]) => void
): Promise<{ results: ICheckResult[]; cleanup: string[] }> {
  const results: ICheckResult[] = CHECKS.map((c) => ({ ...c, status: 'skipped', detail: 'Not run' }))
  const report = (key: string, status: ICheckResult['status'], detail: string) => {
    const r = results.find((x) => x.key === key)!
    r.status = status
    r.detail = detail
    onProgress(results.map((x) => ({ ...x })))
  }
  /** Runs one check; a failure is recorded and later checks that need its objects are skipped. */
  const check = async (key: string, body: () => Promise<string>): Promise<boolean> => {
    try {
      report(key, 'pass', await body())
      return true
    } catch (e: any) {
      report(key, 'fail', e instanceof CheckFailed ? e.message : e?.message || String(e))
      return false
    }
  }

  const stamp = Date.now().toString(36)
  const created = { fields: [] as string[], ctId: '', listId: '' }
  const cleanup: string[] = []

  try {
    const [site, web] = await must(run, [
      { method: 'GET', url: '_api/site?$select=Id', label: 'Read site' },
      { method: 'GET', url: '_api/web?$select=Id,ServerRelativeUrl,Language', label: 'Read web' },
    ])
    const siteId: string = site.data.Id
    const webId: string = web.data.Id
    const webPath: string = web.data.ServerRelativeUrl === '/' ? '' : web.data.ServerRelativeUrl

    const text = { id: newGuid(), name: `SPETestText${stamp}` }
    const choice = { id: newGuid(), name: `SPETestChoice${stamp}` }
    const ctId = '0x0100' + newGuid().replace(/-/g, '').toUpperCase()
    const listUrl = `Lists/SPETest${stamp}`
    let listCtId = ''

    // 1. Site columns from XML
    const fieldsOk = await check('createField', async () => {
      const schemas = [
        `<Field Type="Text" ID="{${text.id}}" Name="${text.name}" StaticName="${text.name}" DisplayName="SPE Test Text ${stamp}" Group="SP Editor Test" />`,
        `<Field Type="Choice" ID="{${choice.id}}" Name="${choice.name}" StaticName="${choice.name}" DisplayName="SPE Test Choice ${stamp}" Group="SP Editor Test" Format="Dropdown"><CHOICES><CHOICE>A</CHOICE><CHOICE>B</CHOICE></CHOICES></Field>`,
      ]
      for (const schemaXml of schemas) {
        await must(run, [
          {
            method: 'POST',
            url: '_api/web/fields/CreateFieldAsXml',
            body: JSON.stringify({ parameters: { SchemaXml: schemaXml, Options: 8 } }),
            label: 'CreateFieldAsXml',
          },
        ])
      }
      created.fields.push(text.id, choice.id)
      const [t, c] = await must(run, [
        { method: 'GET', url: `_api/web/fields(guid'${text.id}')?$select=Id,InternalName`, label: 'Read text column' },
        { method: 'GET', url: `_api/web/fields(guid'${choice.id}')?$select=Id,InternalName`, label: 'Read choice column' },
      ])
      for (const [got, want] of [
        [t.data, text],
        [c.data, choice],
      ] as const) {
        if (!sameGuid(got.Id, want.id)) throw new CheckFailed(`ID changed: expected ${want.id}, got ${got.Id}`)
        if (got.InternalName !== want.name)
          throw new CheckFailed(`Internal name changed: expected ${want.name}, got ${got.InternalName}`)
      }
      return 'Both columns kept their ID and internal name.'
    })

    // 2. Content type with a fixed ID
    const ctOk = await check('createCt', async () => {
      await must(run, [
        {
          method: 'POST',
          url: '_vti_bin/client.svc/ProcessQuery',
          csom: true,
          body: csom.createContentType({ id: ctId, name: `SPE Test CT ${stamp}`, group: 'SP Editor Test' }),
          label: 'ContentTypes.Add',
        },
      ])
      created.ctId = ctId
      const [ct] = await must(run, [
        { method: 'GET', url: `_api/web/contenttypes('${ctId}')?$select=StringId,Name`, label: 'Read content type' },
      ])
      // Content type IDs compare case-insensitively ("0x" prefix, hex digits).
      if (ct.data.StringId?.toUpperCase() !== ctId.toUpperCase()) throw new CheckFailed(`ID changed: got ${ct.data.StringId}`)
      return `Created with ID ${ctId} (parent Item, taken from the ID).`
    })

    // 3. Field links: add, then reorder
    const linksOk =
      fieldsOk &&
      ctOk &&
      (await check('fieldLinks', async () => {
        const readLinks = async () =>
          ((await must(run, [{ method: 'GET', url: `_api/web/contenttypes('${ctId}')/FieldLinks?$select=Name`, label: 'Read field links' }]))[0]
            .data.value as { Name: string }[]).map((l) => l.Name)

        await must(run, [
          {
            method: 'POST',
            url: '_vti_bin/client.svc/ProcessQuery',
            csom: true,
            body: csom.addFieldLinks(siteId, webId, ctId, [text.id, choice.id]),
            label: 'FieldLinks.Add',
          },
        ])
        const added = await readLinks()
        if (!added.includes(text.name) || !added.includes(choice.name))
          throw new CheckFailed(`Columns not linked. Links: ${added.join(', ')}`)

        const wanted = [choice.name, text.name, ...added.filter((n) => n !== choice.name && n !== text.name)]
        await must(run, [
          {
            method: 'POST',
            url: '_vti_bin/client.svc/ProcessQuery',
            csom: true,
            body: csom.reorderFieldLinks(siteId, webId, ctId, wanted),
            label: 'FieldLinks.Reorder',
          },
        ])
        const reordered = await readLinks()
        if (reordered.join('|') !== wanted.join('|'))
          throw new CheckFailed(`Order not applied. Wanted ${wanted.join(', ')}; got ${reordered.join(', ')}`)
        return `Linked both columns, then reordered to: ${reordered.join(', ')}.`
      }))
    if (!(fieldsOk && ctOk)) report('fieldLinks', 'skipped', 'Needs the columns and the content type from checks 1 and 2.')

    // 4. List with a fixed URL (also enables content types and adds ours, for checks 5 and 6)
    const listOk = await check('createList', async () => {
      const [res] = await must(run, [
        {
          method: 'POST',
          url: '_vti_bin/client.svc/ProcessQuery',
          csom: true,
          body: csom.createList({ title: `SPE Test ${stamp}`, url: listUrl, templateType: 100 }),
          label: 'Lists.Add',
        },
      ])
      const listId = String(res.data?.[res.data.length - 1]?.Id ?? '').replace(/[{}/]|Guid\(|\)/g, '')
      const [list] = await must(run, [
        {
          method: 'GET',
          url: `_api/web/getlist('${encodeURIComponent(`${webPath}/${listUrl}`)}')?$select=Id,RootFolder/ServerRelativeUrl&$expand=RootFolder`,
          label: 'Read list by URL',
        },
      ])
      created.listId = list.data.Id
      if (listId && !sameGuid(listId, list.data.Id)) throw new CheckFailed(`List ID mismatch: ${listId} vs ${list.data.Id}`)
      return `Created at ${list.data.RootFolder.ServerRelativeUrl}.`
    })

    if (listOk && ctOk) {
      const [, addCt] = await run(
        [
          { method: 'MERGE', url: `_api/web/lists(guid'${created.listId}')`, body: JSON.stringify({ ContentTypesEnabled: true }), label: 'Enable content types' },
          {
            method: 'POST',
            url: `_api/web/lists(guid'${created.listId}')/ContentTypes/AddAvailableContentType`,
            body: JSON.stringify({ contentTypeId: ctId }),
            label: 'AddAvailableContentType',
          },
        ],
        true
      )
      listCtId = addCt?.ok ? addCt.data?.StringId || addCt.data?.Id?.StringValue || '' : ''
    }

    // 5. Default content type and New menu order
    if (listCtId) {
      await check('ctOrder', async () => {
        await must(run, [
          {
            method: 'PATCH',
            url: `_api/web/lists(guid'${created.listId}')/RootFolder`,
            odata: 'verbose',
            body: JSON.stringify({
              __metadata: { type: 'SP.Folder' },
              UniqueContentTypeOrder: {
                __metadata: { type: 'Collection(SP.ContentTypeId)' },
                results: [{ __metadata: { type: 'SP.ContentTypeId' }, StringValue: listCtId }],
              },
            }),
            label: 'Set UniqueContentTypeOrder',
          },
        ])
        const [folder] = await must(run, [
          { method: 'GET', url: `_api/web/lists(guid'${created.listId}')/RootFolder?$select=UniqueContentTypeOrder`, label: 'Read order' },
        ])
        const order: string[] = (folder.data.UniqueContentTypeOrder || []).map((x: any) => x.StringValue)
        if (order[0] !== listCtId) throw new CheckFailed(`Default not set. Order: ${order.join(', ') || '(empty)'}`)
        return `Our content type is now the default and the only one in the New menu (${order.length} in order).`
      })
    } else {
      report('ctOrder', 'skipped', 'Needs the list with our content type (checks 2 and 4).')
    }

    // 6. Update a site column and push the change to lists
    if (listCtId && linksOk) {
      await check('pushChanges', async () => {
        const [f] = await must(run, [{ method: 'GET', url: `_api/web/fields(guid'${text.id}')?$select=SchemaXml`, label: 'Read SchemaXml' }])
        const doc = new DOMParser().parseFromString(f.data.SchemaXml, 'text/xml')
        const description = `Pushed by SP Editor ${stamp}`
        doc.documentElement.setAttribute('Description', description)
        await must(run, [
          {
            method: 'POST',
            url: '_vti_bin/client.svc/ProcessQuery',
            csom: true,
            body: csom.updateFieldSchemaAndPush(siteId, webId, text.id, new XMLSerializer().serializeToString(doc.documentElement)),
            label: 'UpdateAndPushChanges',
          },
        ])
        const [lf] = await must(run, [
          { method: 'GET', url: `_api/web/lists(guid'${created.listId}')/fields(guid'${text.id}')?$select=Description`, label: 'Read list column' },
        ])
        if (lf.data.Description !== description) throw new CheckFailed(`List column not updated: "${lf.data.Description}"`)
        return 'Site column changed and the change reached the list.'
      })
    } else {
      report('pushChanges', 'skipped', 'Needs the list using our content type and columns (checks 1–4).')
    }

    // 7. View XML
    if (listOk) {
      await check('viewXml', async () => {
        const [v] = await must(run, [
          {
            method: 'POST',
            url: `_api/web/lists(guid'${created.listId}')/views/add`,
            odata: 'verbose',
            body: JSON.stringify({
              parameters: {
                __metadata: { type: 'SP.ViewCreationInformation' },
                Title: `SPE Test View ${stamp}`,
                ViewFields: { results: ['LinkTitle'] },
                RowLimit: 30,
                Paged: true,
                PersonalView: false,
              },
            }),
            label: 'views/add',
          },
        ])
        const viewId: string = v.data.d.Id
        const viewUrl = `_api/web/lists(guid'${created.listId}')/views(guid'${viewId}')`
        const [x] = await must(run, [{ method: 'GET', url: `${viewUrl}?$select=ListViewXml`, label: 'Read ListViewXml' }])
        const doc = new DOMParser().parseFromString(x.data.ListViewXml, 'text/xml')
        const view = doc.documentElement
        const rowLimit = view.getElementsByTagName('RowLimit')[0]
        if (rowLimit) rowLimit.textContent = '7'
        const viewFields = view.getElementsByTagName('ViewFields')[0]
        const ref = doc.createElement('FieldRef')
        ref.setAttribute('Name', 'Modified')
        viewFields?.appendChild(ref)
        const fullXml = new XMLSerializer().serializeToString(view)

        const verify = async () => {
          const [after, fields] = await must(run, [
            { method: 'GET', url: `${viewUrl}?$select=RowLimit`, label: 'Read view' },
            { method: 'GET', url: `${viewUrl}/ViewFields`, label: 'Read view fields' },
          ])
          return after.data.RowLimit === 7 && (fields.data.Items || []).includes('Modified')
        }

        // PnP sets ListViewXml; try the full <View> element first, then its inner XML.
        await must(run, [{ method: 'MERGE', url: viewUrl, body: JSON.stringify({ ListViewXml: fullXml }), label: 'Set ListViewXml (full)' }])
        if (await verify()) return 'Setting ListViewXml with the full <View> element works (row limit and columns changed).'
        const innerXml = Array.from(view.childNodes)
          .map((n) => new XMLSerializer().serializeToString(n))
          .join('')
        await must(run, [{ method: 'MERGE', url: viewUrl, body: JSON.stringify({ ListViewXml: innerXml }), label: 'Set ListViewXml (inner)' }])
        if (await verify()) return 'Setting ListViewXml works with the inner XML of <View> only (not the full element).'
        throw new CheckFailed('ListViewXml was accepted but the view did not change (tried full and inner XML).')
      })
    } else {
      report('viewXml', 'skipped', 'Needs the list from check 4.')
    }

    // 8. Term store over SharePoint REST v2.1
    await check('termStore', async () => {
      const [store] = await must(run, [{ method: 'GET', url: '_api/v2.1/termStore', label: 'Read term store' }])
      const [groups] = await must(run, [{ method: 'GET', url: '_api/v2.1/termStore/groups', label: 'Read term groups' }])
      const groupList: any[] = groups.data.value || []
      let setsInfo = 'no groups to read sets from'
      if (groupList.length > 0) {
        const [sets] = await must(run, [
          { method: 'GET', url: `_api/v2.1/termStore/groups/${groupList[0].id}/sets`, label: 'Read term sets' },
        ])
        setsInfo = `${(sets.data.value || []).length} term set(s) in group "${groupList[0].displayName}"`
      }
      // Does the v2.1 store id equal the SspId that managed metadata columns store?
      let sspInfo = 'no managed metadata column found to compare SspId'
      const [kw] = await run(
        [{ method: 'GET', url: `_api/web/availablefields/getbyinternalnameortitle('TaxKeyword')?$select=SchemaXml`, label: 'Read TaxKeyword' }],
        false
      )
      const ssp = kw?.ok ? /<Name>SspId<\/Name>\s*<Value[^>]*>([^<]+)</.exec(kw.data.SchemaXml)?.[1] : undefined
      if (ssp) sspInfo = sameGuid(ssp, store.data.id) ? 'store id equals the SspId in columns' : `store id ${store.data.id} differs from column SspId ${ssp}`
      return `Term store ${store.data.id}; ${groupList.length} group(s); ${setsInfo}; ${sspInfo}.`
    })

    // 9. Managed metadata column: hidden note column + taxonomy column, then on a list
    await check('taxonomy', async () => {
      const [store, groups] = await must(run, [
        { method: 'GET', url: '_api/v2.1/termStore?$select=id', label: 'Read term store' },
        { method: 'GET', url: '_api/v2.1/termStore/groups', label: 'Read term groups' },
      ])
      const sspId: string = store.data.id
      // Prefer a group of the organization's own; System holds the special Keywords set.
      const groupList: any[] = [...(groups.data.value || [])].sort(
        (a, b) => Number(a.displayName === 'System') - Number(b.displayName === 'System')
      )
      let termSet: { id: string; name: string; group: string } | undefined
      for (const group of groupList.slice(0, 6)) {
        const [sets] = await run([{ method: 'GET', url: `_api/v2.1/termStore/groups/${group.id}/sets`, label: 'Read term sets' }], false)
        const first = sets?.ok ? (sets.data.value || [])[0] : undefined
        if (first) {
          termSet = { id: first.id, name: first.localizedNames?.[0]?.name ?? first.id, group: group.displayName }
          break
        }
      }
      if (!termSet) throw new CheckFailed('No term set found in the term store to link the column to.')

      const [hiddenList, rootWeb] = await must(run, [
        { method: 'GET', url: "_api/site/rootweb/lists/getbytitle('TaxonomyHiddenList')?$select=Id", label: 'Read TaxonomyHiddenList' },
        { method: 'GET', url: '_api/site/rootweb?$select=Id', label: 'Read root web' },
      ])

      const mm = { id: newGuid(), name: `SPETestMM${stamp}` }
      const note = { id: newGuid(), name: `${mm.name}TaxHTField0` }
      const value = (type: string, v: string) =>
        `<Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:${type}" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">${v}</Value>`
      const prop = (name: string, type: string, v: string) => `<Property><Name>${name}</Name>${value(type, v)}</Property>`
      const noteXml = `<Field Type="Note" ID="{${note.id}}" Name="${note.name}" StaticName="${note.name}" DisplayName="${mm.name}_0" Group="SP Editor Test" Hidden="TRUE" CanToggleHidden="TRUE" ShowInViewForms="FALSE" Required="FALSE" />`
      const mmXml =
        `<Field Type="TaxonomyFieldType" ID="{${mm.id}}" Name="${mm.name}" StaticName="${mm.name}" DisplayName="SPE Test MM ${stamp}" Group="SP Editor Test" ` +
        `ShowField="Term${web.data.Language || 1033}" Required="FALSE" Mult="FALSE" List="{${hiddenList.data.Id}}" WebId="{${rootWeb.data.Id}}">` +
        `<Default></Default><Customization><ArrayOfProperty>` +
        prop('SspId', 'string', sspId) +
        prop('TermSetId', 'string', termSet.id) +
        prop('AnchorId', 'string', '00000000-0000-0000-0000-000000000000') +
        prop('TextField', 'string', `{${note.id}}`) +
        prop('IsPathRendered', 'boolean', 'false') +
        prop('IsKeyword', 'boolean', 'false') +
        prop('Open', 'boolean', 'false') +
        prop('CreateValuesInEditForm', 'boolean', 'false') +
        `</ArrayOfProperty></Customization></Field>`

      const createField = (xml: string, label: string): ISpRequest => ({
        method: 'POST',
        url: '_api/web/fields/CreateFieldAsXml',
        body: JSON.stringify({ parameters: { SchemaXml: xml, Options: 8 } }),
        label,
      })
      await must(run, [createField(noteXml, 'Create note column')])
      created.fields.unshift(note.id)
      await must(run, [createField(mmXml, 'Create managed metadata column')])
      created.fields.unshift(mm.id) // deleted before its note column

      // SharePoint's own view of the column: linked to the store, term set and note column?
      const [read] = await must(run, [{ method: 'GET', url: `_api/web/fields(guid'${mm.id}')`, label: 'Read managed metadata column' }])
      const f = read.data
      const problems: string[] = []
      if (f.TypeAsString !== 'TaxonomyFieldType') problems.push(`type is ${f.TypeAsString}`)
      if (!sameGuid(f.SspId, sspId)) problems.push(`SspId is ${f.SspId}`)
      if (!sameGuid(f.TermSetId, termSet.id)) problems.push(`TermSetId is ${f.TermSetId}`)
      if (!sameGuid(f.TextField, note.id)) problems.push(`TextField is ${f.TextField}`)
      if (f.IsTermSetValid === false) problems.push('SharePoint says the term set is not valid')
      if (problems.length) throw new CheckFailed(`Column created but not linked correctly: ${problems.join('; ')}.`)
      const linked = `Linked to term set "${termSet.name}" in group "${termSet.group}"${f.IsTermSetValid === true ? ' (IsTermSetValid)' : ''}`

      if (!created.listId) return `${linked}. Not added to a list: the test list from check 4 wasn't created.`
      await must(run, [
        {
          method: 'POST',
          url: '_vti_bin/client.svc/ProcessQuery',
          csom: true,
          body: csom.addFieldToList(siteId, webId, created.listId, mm.id),
          label: 'Add to list',
        },
      ])
      const [listField, catchAll] = await run(
        [
          { method: 'GET', url: `_api/web/lists(guid'${created.listId}')/fields(guid'${mm.id}')?$select=Id`, label: 'Read list column' },
          { method: 'GET', url: `_api/web/lists(guid'${created.listId}')/fields/getbyinternalnameortitle('TaxCatchAll')?$select=Id`, label: 'Read TaxCatchAll' },
        ],
        false
      )
      if (!listField?.ok) throw new CheckFailed(`${linked}, but adding it to the list failed: ${listField?.error}`)
      if (!catchAll?.ok) throw new CheckFailed(`${linked} and added to the list, but the list has no TaxCatchAll column, so values can't be saved.`)
      return `${linked}; added to a list with its TaxCatchAll column.`
    })
  } catch (e: any) {
    // Setup failed (reading the site/web); the checks were never started.
    cleanup.push(`Setup failed: ${e?.message || String(e)}`)
  } finally {
    // Delete in dependency order: list, then content type, then site columns.
    const deletions: ISpRequest[] = []
    if (created.listId) deletions.push({ method: 'DELETE', url: `_api/web/lists(guid'${created.listId}')`, label: 'Delete test list' })
    if (created.ctId) deletions.push({ method: 'DELETE', url: `_api/web/contenttypes('${created.ctId}')`, label: 'Delete test content type' })
    for (const id of created.fields) deletions.push({ method: 'DELETE', url: `_api/web/fields(guid'${id}')`, label: `Delete test column ${id}` })
    if (deletions.length) {
      const done = await run(deletions, false)
      for (const r of done) cleanup.push(`${r.label}: ${r.ok ? 'done' : r.error}`)
    }
  }

  return { results, cleanup }
}
