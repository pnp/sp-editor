/** Builds the template XML for a resolved selection. */
import type { IResolvedSelection } from './dependencies'
import { getCustomizationProperty, isTaxonomyType, normalizeGuid, parseXml } from './fieldSchema'
import type { ISiteSchema } from './model'
import { buildTemplateXml } from './serialize'
import { orderForTemplate, tokenizeFieldSchema } from './tokenize'
import type { ISpRequest, RunRequests } from './transport'

export interface IExportResult {
  xml: string
  warnings: string[]
}

export async function exportTemplate(
  run: RunRequests,
  schema: ISiteSchema,
  selection: IResolvedSelection,
  generator: string
): Promise<IExportResult> {
  const warnings = [...selection.warnings]
  const termSetTokens = await lookUpTermSets(run, selection, warnings)

  const ctx = {
    webId: schema.webId,
    lists: schema.lists,
    titlesByInternalName: new Map(schema.fields.map((f) => [f.internalName, f.title])),
    termSetTokens,
  }
  const fieldSchemas = orderForTemplate(selection.fields).map((field) => {
    try {
      const result = tokenizeFieldSchema(field, ctx)
      warnings.push(...result.warnings)
      return result.schemaXml
    } catch (e: any) {
      warnings.push(`Column "${field.title}" was exported unchanged: ${e?.message || e}`)
      return field.schemaXml
    }
  })

  return {
    xml: buildTemplateXml({ fieldSchemas, contentTypes: selection.contentTypes, generator }),
    warnings,
  }
}

/**
 * Term set ID → {termsetid:Group:Term Set}, read with SharePoint's own term store API
 * (/_api/v2.1/termStore; no Graph needed). Names are in the store's default language, as PnP uses.
 */
async function lookUpTermSets(run: RunRequests, selection: IResolvedSelection, warnings: string[]): Promise<Map<string, string>> {
  const termSetIds = new Set<string>()
  for (const field of selection.fields) {
    if (!isTaxonomyType(field.type)) continue
    try {
      const id = normalizeGuid(getCustomizationProperty(parseXml(field.schemaXml), 'TermSetId')?.textContent)
      if (id && id !== '00000000-0000-0000-0000-000000000000') termSetIds.add(id)
    } catch {
      // unreadable schema; tokenizeFieldSchema reports it
    }
  }
  const tokens = new Map<string, string>()
  if (termSetIds.size === 0) return tokens

  const ids = Array.from(termSetIds)
  const requests: ISpRequest[] = [{ method: 'GET', url: '_api/v2.1/termStore?$select=defaultLanguageTag', label: 'term store' }]
  for (const id of ids) {
    requests.push({ method: 'GET', url: `_api/v2.1/termStore/sets/${id}`, label: `set ${id}` })
    requests.push({ method: 'GET', url: `_api/v2.1/termStore/sets/${id}/parentGroup`, label: `group ${id}` })
  }
  const results = await run(requests, false)
  const language: string = results[0]?.ok ? results[0].data.defaultLanguageTag : ''
  if (!results[0]?.ok) warnings.push(`Couldn't read the term store: ${results[0]?.error ?? 'no answer'}.`)

  ids.forEach((id, i) => {
    const set = results[1 + i * 2]
    const group = results[2 + i * 2]
    if (!set?.ok || !group?.ok) return
    const names: { name: string; languageTag: string }[] = set.data.localizedNames || []
    const setName = (names.find((n) => n.languageTag === language) || names[0])?.name
    if (!setName) return
    const groupName = group.data.scope === 'siteCollection' ? '{sitecollectiontermgroupname}' : group.data.displayName
    tokens.set(id, `{termsetid:${groupName}:${setName}}`)
  })
  return tokens
}

/** The commands to apply an exported file with PnP PowerShell. */
export function powerShellCommand(webUrl: string, fileName: string): string {
  const origin = new URL(webUrl).origin
  return [
    `Connect-PnPOnline -Url "${origin}/sites/<target-site>" -ClientId "<your-entra-app-id>"`,
    `Invoke-PnPSiteTemplate -Path ".\\${fileName}"`,
  ].join('\n')
}
