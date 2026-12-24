/**
 * Prepares a site column's SchemaXml for a template, following PnP Framework's
 * ObjectField export so PnP PowerShell resolves the result on any site:
 *
 * - Version is removed.
 * - Lookup columns (with a List attribute): every list ID of the web becomes
 *   {listid:List Title} and the web ID becomes {siteid}.
 * - Managed metadata: SspId becomes {sitecollectiontermstoreid}, TermSetId becomes
 *   {termsetid:Group:Term Set} (group {sitecollectiontermgroupname} for the site's own group).
 * - Calculated: internal names in the formula become [Display Name] and <FieldRefs> is
 *   removed. Unlike PnP, only whole names are replaced (so "Cost" leaves "CostCenter" alone).
 */
import { childElement, getCustomizationProperty, getFieldRefNames, isTaxonomyType, normalizeGuid, parseXml, serializeXml } from './fieldSchema'
import type { IListInfo, ISiteColumn } from './model'
import { xmlEscape } from './csom'

export interface ITokenizeContext {
  webId: string
  lists: IListInfo[]
  /** Display titles by internal name, for calculated formulas. */
  titlesByInternalName: Map<string, string>
  /** Term set ID (lower-case) → {termsetid:…} token, for the term sets we could look up. */
  termSetTokens: Map<string, string>
}

export interface ITokenizeResult {
  schemaXml: string
  warnings: string[]
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function tokenizeFieldSchema(field: ISiteColumn, ctx: ITokenizeContext): ITokenizeResult {
  const warnings: string[] = []
  const element = parseXml(field.schemaXml)

  element.removeAttribute('Version')

  if (isTaxonomyType(field.type)) {
    const ssp = getCustomizationProperty(element, 'SspId')
    if (ssp) ssp.textContent = '{sitecollectiontermstoreid}'
    const termSet = getCustomizationProperty(element, 'TermSetId')
    const termSetId = normalizeGuid(termSet?.textContent)
    if (termSet && termSetId && termSetId !== '00000000-0000-0000-0000-000000000000') {
      const token = ctx.termSetTokens.get(termSetId)
      if (token) termSet.textContent = token
      else warnings.push(`Term set of "${field.title}" couldn't be looked up; its ID ${termSetId} is kept, so it must exist on the target.`)
    }
  }

  if (field.type === 'Calculated') {
    const formula = childElement(element, 'Formula')
    if (formula?.textContent) {
      let text = formula.textContent
      for (const name of getFieldRefNames(element)) {
        const title = ctx.titlesByInternalName.get(name)
        if (!title) continue
        // [Name] or a bare Name that isn't part of a longer name.
        const pattern = new RegExp(`\\[${escapeRegExp(name)}\\]|(?<![\\w\\[])${escapeRegExp(name)}(?![\\w\\]])`, 'g')
        text = text.replace(pattern, () => `[${title}]`)
      }
      formula.textContent = text
    }
    const refs = childElement(element, 'FieldRefs')
    if (refs) element.removeChild(refs)
  }

  let xml = serializeXml(element)

  if (element.getAttribute('List')) {
    for (const list of ctx.lists) {
      xml = xml.replace(new RegExp(escapeRegExp(list.id), 'gi'), () => `{listid:${xmlEscape(list.title)}}`)
    }
    const webId = normalizeGuid(ctx.webId)
    xml = xml.replace(new RegExp(`\\{${escapeRegExp(webId)}\\}`, 'gi'), '{{siteid}}')
    xml = xml.replace(new RegExp(escapeRegExp(webId), 'gi'), '{siteid}')
  }

  return { schemaXml: xml, warnings }
}

/** Template field order, as PnP writes it: taxonomy note columns first, calculated last. */
export function orderForTemplate(fields: ISiteColumn[]): ISiteColumn[] {
  const noteIds = new Set<string>()
  for (const f of fields) {
    if (!isTaxonomyType(f.type)) continue
    try {
      const id = normalizeGuid(getCustomizationProperty(parseXml(f.schemaXml), 'TextField')?.textContent)
      if (id) noteIds.add(id)
    } catch {
      // unreadable schema: keep its place
    }
  }
  const notes = fields.filter((f) => noteIds.has(f.id))
  const calculated = fields.filter((f) => f.type === 'Calculated' && !noteIds.has(f.id))
  const rest = fields.filter((f) => !noteIds.has(f.id) && f.type !== 'Calculated')
  return [...notes, ...rest, ...calculated]
}
