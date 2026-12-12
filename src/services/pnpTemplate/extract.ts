/** Reads site columns, content types and lists of the current web over REST. */
import type { RunRequests } from './transport'
import { isBuiltInContentType, isBuiltInField } from './builtInIds'
import { normalizeGuid } from './fieldSchema'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from './model'

const CT_SELECT = [
  'StringId',
  'Name',
  'Description',
  'Group',
  'Hidden',
  'Sealed',
  'ReadOnly',
  'NewFormUrl',
  'EditFormUrl',
  'DisplayFormUrl',
  'DocumentTemplate',
  'SchemaXml',
  'FieldLinks/Id',
  'FieldLinks/Name',
  'FieldLinks/Required',
  'FieldLinks/Hidden',
].join(',')

export async function readSiteSchema(run: RunRequests): Promise<ISiteSchema> {
  const results = await run(
    [
      { method: 'GET', url: '_api/site?$select=Id,Url', label: 'site' },
      { method: 'GET', url: '_api/web?$select=Id,Title,Url', label: 'web' },
      {
        method: 'GET',
        url: '_api/web/fields?$select=Id,InternalName,Title,TypeAsString,Group,Hidden,SchemaXml',
        label: 'site columns',
      },
      { method: 'GET', url: `_api/web/contenttypes?$select=${CT_SELECT}&$expand=FieldLinks`, label: 'content types' },
      {
        method: 'GET',
        url: '_api/web/lists?$select=Id,Title,Hidden,RootFolder/ServerRelativeUrl&$expand=RootFolder',
        label: 'lists',
      },
    ],
    true
  )
  const failed = results.find((r) => !r.ok)
  if (failed || results.length < 5) throw new Error(`Could not read ${failed?.label ?? 'the site'}: ${failed?.error ?? ''}`)
  const [site, web, fields, contentTypes, lists] = results.map((r) => r.data)

  const schema: ISiteSchema = {
    siteId: site.Id,
    siteUrl: site.Url,
    webId: web.Id,
    webUrl: web.Url,
    webTitle: web.Title,
    fields: (fields.value as any[]).map(
      (f): ISiteColumn => ({
        id: normalizeGuid(f.Id),
        internalName: f.InternalName,
        title: f.Title,
        group: f.Group || '',
        type: f.TypeAsString,
        hidden: !!f.Hidden,
        builtIn: isBuiltInField(f.Id) || isSharePointSource(f.SchemaXml || ''),
        schemaXml: f.SchemaXml,
      })
    ),
    contentTypes: (contentTypes.value as any[]).map(
      (ct): IContentTypeInfo => ({
        id: ct.StringId,
        name: ct.Name,
        description: ct.Description || '',
        group: ct.Group || '',
        hidden: !!ct.Hidden,
        sealed: !!ct.Sealed,
        readOnly: !!ct.ReadOnly,
        newFormUrl: ct.NewFormUrl || '',
        editFormUrl: ct.EditFormUrl || '',
        displayFormUrl: ct.DisplayFormUrl || '',
        documentTemplate: ct.DocumentTemplate || '',
        fieldLinks: ((ct.FieldLinks ?? []) as any[]).map((l) => ({
          id: normalizeGuid(l.Id),
          name: l.Name,
          required: !!l.Required,
          hidden: !!l.Hidden,
        })),
        builtIn: isBuiltInContentType(ct.StringId),
        fromHub: isFromContentTypeHub(ct.StringId, ct.SchemaXml || ''),
        schemaXml: ct.SchemaXml || '',
      })
    ),
    lists: (lists.value as any[]).map((l) => ({
      id: normalizeGuid(l.Id),
      title: l.Title,
      url: l.RootFolder?.ServerRelativeUrl || '',
      hidden: !!l.Hidden,
    })),
  }
  markFeatureContentTypes(schema)
  return schema
}

/** Fields created by SharePoint's own features have a schemas.microsoft.com SourceID; custom ones have a web ID. */
export function isSharePointSource(schemaXml: string): boolean {
  const sourceId = /\sSourceID="([^"]*)"/.exec(schemaXml)?.[1] ?? ''
  return /^https?:\/\/schemas\.microsoft\.com\/sharepoint/i.test(sourceId)
}

/**
 * Newer SharePoint content types (e.g. Html Page) aren't in PnP's built-in list. One counts as built-in when
 * all its columns are built-in, and a feature provisioned it (FeatureId), or it's sealed or in the _Hidden group
 * (neither is possible in the UI; e.g. Design File), or at least one column comes from a newer SharePoint
 * feature (Microsoft SourceID, not in PnP's list; e.g. Html Page). A content type made in the UI with
 * only old built-in columns like Comments stays exportable, and one with any custom column always does.
 */
export function markFeatureContentTypes(schema: ISiteSchema) {
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]))
  for (const ct of schema.contentTypes) {
    if (ct.builtIn) continue
    const columns = ct.fieldLinks.map((l) => fieldsById.get(l.id))
    if (!columns.every((f) => f?.builtIn ?? true)) continue
    const fromFeature = /<ContentType\b[^>]*\sFeatureId="/.test(ct.schemaXml)
    const usesNewerSharePointColumns = columns.some((f) => f && !isBuiltInField(f.id) && isSharePointSource(f.schemaXml))
    const systemOnly = ct.sealed || ct.group === '_Hidden'
    if (fromFeature || systemOnly || usesNewerSharePointColumns) ct.builtIn = true
  }
}

/**
 * A content type is syndicated from the hub when its SchemaXml carries a
 * ContentTypeSync document for its own ID (an inherited one names the parent).
 * Same rule as PnP Framework's ObjectContentType.IsContentTypeFromSyndication.
 */
export function isFromContentTypeHub(ctId: string, schemaXml: string): boolean {
  const m = /<XmlDocument NamespaceURI="Microsoft\.SharePoint\.Taxonomy\.ContentTypeSync">([^<]+)<\/XmlDocument>/.exec(schemaXml)
  if (!m) return false
  try {
    const decoded = atob(m[1].trim())
    const syncedId = /ContentTypeId="(0x[0-9A-Fa-f]+)"/.exec(decoded)?.[1]
    return !!syncedId && syncedId.toUpperCase() === ctId.toUpperCase()
  } catch {
    return false
  }
}
