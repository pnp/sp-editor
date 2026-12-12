/**
 * Importing a PnP provisioning template: site columns and content types.
 *
 * 1. parseTemplate reads <pnp:SiteFields> and <pnp:ContentTypes> (any schema version); other
 *    template parts are listed as skipped.
 * 2. resolveTokens fills in PnP tokens ({siteid}, {listid:Title}, {termsetid:Group:Set}, …)
 *    with this site's values.
 * 3. buildPlan decides per item: create, exists (left alone for now), conflict or blocked.
 * 4. applyPlan creates the selected items in dependency order.
 */
import * as csom from './csom'
import { xmlEscape } from './csom'
import { isTaxonomyKind, ITaxonomyContext, ITermGroup, ITermSetOption, readTaxonomyContext, readTermGroups, readTermSets } from './create'
import { getCustomizationProperty, normalizeGuid, parseXml, serializeXml } from './fieldSchema'
import type { IListInfo, ISiteSchema } from './model'
import type { ISpRequest, ISpResponse, RunRequests } from './transport'

// ---------------------------------------------------------------- reading

export interface ITemplateColumn {
  id: string
  internalName: string
  title: string
  type: string
  /** As in the file, tokens included. */
  schemaXml: string
}

export interface ITemplateFieldRef {
  id: string
  name: string
  required: boolean
  hidden: boolean
}

export interface ITemplateContentType {
  id: string
  name: string
  description: string
  group: string
  fieldRefs: ITemplateFieldRef[]
}

export interface IParsedTemplate {
  columns: ITemplateColumn[]
  contentTypes: ITemplateContentType[]
  /** Template parts this import doesn't handle yet, e.g. "Lists". */
  skipped: string[]
  /** Number of <ProvisioningTemplate> elements; only the first is read. */
  templateCount: number
  /** <pnp:Preferences><pnp:Parameters>, for {parameter:Key} tokens. */
  parameters: Map<string, string>
}

const childrenNamed = (parent: Element, localName: string) => Array.from(parent.children).filter((c) => c.localName === localName)
const isTrue = (value: string | null) => (value ?? '').toLowerCase() === 'true'

export function parseTemplate(xml: string): IParsedTemplate {
  let root: Element
  try {
    root = parseXml(xml.replace(/^﻿/, ''))
  } catch (e: any) {
    throw new Error(`The file isn't valid XML: ${e?.message || e}`)
  }
  const templates = root.localName === 'ProvisioningTemplate' ? [root] : Array.from(root.getElementsByTagNameNS('*', 'ProvisioningTemplate'))
  if (templates.length === 0) throw new Error('No <pnp:ProvisioningTemplate> found. Is this a PnP provisioning template?')
  const template = templates[0]

  const parameters = new Map<string, string>()
  for (const p of Array.from(root.getElementsByTagNameNS('*', 'Parameter'))) {
    const key = p.getAttribute('Key')
    if (key && p.parentElement?.localName === 'Parameters') parameters.set(key.toLowerCase(), p.textContent ?? '')
  }
  const result: IParsedTemplate = { columns: [], contentTypes: [], skipped: [], templateCount: templates.length, parameters }
  for (const part of Array.from(template.children)) {
    if (part.localName === 'SiteFields') {
      for (const field of childrenNamed(part, 'Field')) {
        const schemaXml = serializeXml(field).replace(/ xmlns(:\w+)?="http:\/\/schemas\.dev\.office\.com\/PnP\/[^"]*"/g, '')
        result.columns.push({
          id: normalizeGuid(field.getAttribute('ID')),
          internalName: field.getAttribute('Name') || field.getAttribute('StaticName') || '',
          title: field.getAttribute('DisplayName') || field.getAttribute('Name') || '',
          type: field.getAttribute('Type') || '',
          schemaXml,
        })
      }
    } else if (part.localName === 'ContentTypes') {
      for (const ct of childrenNamed(part, 'ContentType')) {
        const refs = childrenNamed(ct, 'FieldRefs')[0]
        result.contentTypes.push({
          id: (ct.getAttribute('ID') || '').trim().replace(/^0X/, '0x'),
          name: ct.getAttribute('Name') || '',
          description: ct.getAttribute('Description') || '',
          group: ct.getAttribute('Group') || '',
          fieldRefs: refs
            ? childrenNamed(refs, 'FieldRef').map((r) => ({
                id: normalizeGuid(r.getAttribute('ID')),
                name: r.getAttribute('Name') || '',
                required: isTrue(r.getAttribute('Required')),
                hidden: isTrue(r.getAttribute('Hidden')),
              }))
            : [],
        })
      }
    } else if (!result.skipped.includes(part.localName)) {
      result.skipped.push(part.localName)
    }
  }
  return result
}

// ---------------------------------------------------------------- tokens

export interface IImportContext {
  siteId: string
  webId: string
  /** Server-relative URLs, e.g. /sites/x and /sites/x/sub. */
  siteUrl: string
  webUrl: string
  lists: IListInfo[]
  /** Read when the template has managed metadata columns. */
  taxonomy?: ITaxonomyContext
  termSets?: ITermSetOption[]
  termGroups?: ITermGroup[]
  /** Lower-case key → value, from the file's <pnp:Parameters>. */
  parameters: Map<string, string>
  /** Lower-case internal name → column, from the site and the file, for {fieldtitle:…} and {fieldid:…}. */
  columnsByName: Map<string, { id: string; title: string }>
}

/** Everything the tokens need, read from the site. The term store is read only if the file uses it. */
export async function readImportContext(
  run: RunRequests,
  schema: ISiteSchema,
  template: IParsedTemplate
): Promise<{ ctx: IImportContext; warnings: string[] }> {
  const warnings: string[] = []
  const path = (url: string) => {
    try {
      return new URL(url).pathname.replace(/\/$/, '') || '/'
    } catch {
      return url
    }
  }
  const columnsByName = new Map<string, { id: string; title: string }>()
  for (const f of schema.fields) columnsByName.set(f.internalName.toLowerCase(), { id: f.id, title: f.title })
  for (const c of template.columns) if (!columnsByName.has(c.internalName.toLowerCase())) columnsByName.set(c.internalName.toLowerCase(), { id: c.id, title: c.title })

  const ctx: IImportContext = {
    siteId: normalizeGuid(schema.siteId),
    webId: normalizeGuid(schema.webId),
    siteUrl: path(schema.siteUrl || schema.webUrl),
    webUrl: path(schema.webUrl),
    lists: schema.lists,
    columnsByName,
    parameters: template.parameters,
  }
  const text = template.columns.map((c) => c.schemaXml).join('')
  if (usesTaxonomy(template) || /\{(sitecollection)?(termstoreid|termsetid|sitecollectiontermgroup)/.test(text)) {
    try {
      ;[ctx.taxonomy, ctx.termSets, ctx.termGroups] = await Promise.all([readTaxonomyContext(run), readTermSets(run), readTermGroups(run)])
    } catch (e: any) {
      warnings.push(`The term store couldn't be read, so managed metadata columns can't be imported: ${e?.message || e}`)
    }
  }
  return { ctx, warnings }
}

const TOKEN = /\{([a-z]+)(?::([^{}]*))?\}/g

const unescapeXml = (text: string) =>
  text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** Tokens a template's columns use, to know what to read from the site before planning. */
export function usesTaxonomy(template: IParsedTemplate): boolean {
  return template.columns.some((c) => c.type.startsWith('TaxonomyFieldType'))
}

/** The direct parent's ID, upper-case like the input: "0x0100" + GUID → "0X01", "0x0101" → "0X01". */
export function directParentId(id: string): string | undefined {
  const upper = id.toUpperCase()
  if (upper.length >= 38 && upper.slice(-34, -32) === '00') return upper.slice(0, -34)
  if (upper.length >= 6) return upper.slice(0, -2)
  return undefined
}

/** A name from the file with its tokens filled in where possible, as plain text. */
const displayText = (text: string, ctx: IImportContext) => unescapeXml(resolveTokens(text, ctx).text)

export interface IResolved {
  text: string
  /** Tokens that couldn't be filled in, described for people. */
  missing: string[]
}

/** Fills in PnP tokens with this site's values. Nested tokens (a group name inside {termsetid:…}) are filled first. */
export function resolveTokens(text: string, ctx: IImportContext): IResolved {
  const missing: string[] = []
  const siteGroup = ctx.termGroups?.find((g) => g.scope === 'siteCollection')
  const replaceOnce = (input: string) =>
    input.replace(TOKEN, (whole, name: string, arg?: string) => {
      const value = arg === undefined ? undefined : unescapeXml(arg)
      switch (name) {
        case 'siteid':
        case 'webid':
          return ctx.webId
        case 'sitecollectionid':
          return ctx.siteId
        case 'site':
          return ctx.webUrl
        case 'sitecollection':
          return ctx.siteUrl
        case 'sitecollectiontermstoreid':
        case 'termstoreid':
          if (ctx.taxonomy) return ctx.taxonomy.sspId
          missing.push('the term store')
          return whole
        case 'sitecollectiontermgroupname':
          if (siteGroup) return siteGroup.name
          missing.push("the site collection's term group")
          return whole
        case 'sitecollectiontermgroupid':
          if (siteGroup) return siteGroup.id
          missing.push("the site collection's term group")
          return whole
        case 'parameter': {
          const parameter = ctx.parameters.get((value ?? '').toLowerCase())
          if (parameter !== undefined) return xmlEscape(parameter)
          missing.push(`the parameter "${value}" (not in the file's <pnp:Parameters>)`)
          return whole
        }
        case 'fieldtitle':
        case 'fieldid': {
          const column = ctx.columnsByName.get((value ?? '').toLowerCase())
          if (column) return name === 'fieldtitle' ? xmlEscape(column.title) : column.id
          missing.push(`the column ${value}`)
          return whole
        }
        case 'listid': {
          const list = ctx.lists.find((l) => l.title.toLowerCase() === (value ?? '').toLowerCase())
          if (list) return list.id
          missing.push(`the list "${value}"`)
          return whole
        }
        case 'listurl': {
          const list = ctx.lists.find((l) => l.title.toLowerCase() === (value ?? '').toLowerCase())
          if (list) return list.url.replace(ctx.webUrl.replace(/\/$/, '') + '/', '')
          missing.push(`the list "${value}"`)
          return whole
        }
        case 'termsetid': {
          // {termsetid:Group:Set}; the group may itself have been a token, already filled in.
          if (value && value.includes('{')) return whole
          const at = (value ?? '').indexOf(':')
          const group = at >= 0 ? value!.slice(0, at) : ''
          const setName = at >= 0 ? value!.slice(at + 1) : value ?? ''
          const set = ctx.termSets?.find(
            (s) => s.group.toLowerCase() === group.toLowerCase() && s.names.some((n) => n.toLowerCase() === setName.toLowerCase())
          )
          if (set) return set.id
          missing.push(`the term set "${setName}" in group "${group}"`)
          return whole
        }
        default:
          missing.push(`a value for {${name}${arg !== undefined ? ':' + arg : ''}}, which this import doesn't know`)
          return whole
      }
    })
  // Inner tokens first: resolve until nothing changes (at most a few rounds).
  let current = text
  for (let i = 0; i < 3; i++) {
    missing.length = 0
    const next = replaceOnce(current)
    if (next === current) break
    current = next
  }
  return { text: current, missing: Array.from(new Set(missing)) }
}

// ---------------------------------------------------------------- plan

export type PlanAction = 'create' | 'exists' | 'conflict' | 'blocked'

export interface IPlanItem {
  /** "column:<id>" or "contentType:<id>". */
  key: string
  kind: 'column' | 'contentType'
  id: string
  name: string
  /** Internal name or content type ID, shown next to the name. */
  detail: string
  action: PlanAction
  reason?: string
  /** Only for create items: whether the user left it ticked. */
  selected: boolean
  /** Columns: the SchemaXml with tokens filled in. */
  schemaXml?: string
  contentType?: ITemplateContentType
  /** Content types: the parent's ID (on the site or in the file). */
  parentId?: string
  type?: string
}

const columnKey = (id: string) => `column:${id}`
const contentTypeKey = (id: string) => `contentType:${id.toUpperCase().replace(/^0X/, "0x")}`

const NOTE_LINK = (schemaXml: string) => {
  try {
    return normalizeGuid(getCustomizationProperty(parseXml(schemaXml), 'TextField')?.textContent)
  } catch {
    return ''
  }
}

/** Managed metadata columns always point to this site's TaxonomyHiddenList and root web. */
function bindTaxonomy(schemaXml: string, taxonomy: ITaxonomyContext): string {
  const field = parseXml(schemaXml)
  field.setAttribute('List', `{${taxonomy.hiddenListId}}`)
  field.setAttribute('WebId', `{${taxonomy.rootWebId}}`)
  return serializeXml(field)
}

/** Column references in a calculated formula, by display name. */
const formulaReferences = (schemaXml: string): string[] => {
  const formula = unescapeXml(/<Formula>([\s\S]*?)<\/Formula>/.exec(schemaXml)?.[1] ?? '')
  const names: string[] = []
  const pattern = /\[([^\]]+)\]/g
  for (let m = pattern.exec(formula); m; m = pattern.exec(formula)) names.push(m[1])
  return names
}

/**
 * What would happen to each item. Unticked items (excluded keys) and blocked items make the
 * items that depend on them blocked too.
 */
export function buildPlan(template: IParsedTemplate, schema: ISiteSchema, ctx: IImportContext, excluded: Set<string> = new Set()): IPlanItem[] {
  const siteFieldsById = new Map(schema.fields.map((f) => [f.id, f]))
  const siteFieldNames = new Map(schema.fields.map((f) => [f.internalName.toLowerCase(), f]))
  const siteCtsById = new Map(schema.contentTypes.map((c) => [c.id.toUpperCase(), c]))
  const siteCtNames = new Map(schema.contentTypes.map((c) => [c.name.toLowerCase(), c]))

  // Columns: notes (TextField of managed metadata columns) first, calculated last, as they're created.
  const noteIds = new Set(template.columns.filter((c) => c.type.startsWith('TaxonomyFieldType')).map((c) => NOTE_LINK(c.schemaXml)))
  const ordered = [
    ...template.columns.filter((c) => noteIds.has(c.id)),
    ...template.columns.filter((c) => !noteIds.has(c.id) && c.type !== 'Calculated'),
    ...template.columns.filter((c) => !noteIds.has(c.id) && c.type === 'Calculated'),
  ]

  const items: IPlanItem[] = []
  /** Columns that will exist after the import: on the site, or created by it. */
  const available = new Set(schema.fields.map((f) => f.id))
  const availableTitles = new Set(schema.fields.map((f) => f.title.toLowerCase()))

  for (const column of ordered) {
    const item: IPlanItem = {
      key: columnKey(column.id),
      kind: 'column',
      id: column.id,
      // Tokens such as {parameter:…} filled in, on every row, also the ones that won't be created.
      name: displayText(column.title, ctx),
      detail: column.internalName,
      type: column.type,
      action: 'create',
      selected: !excluded.has(columnKey(column.id)),
    }
    items.push(item)
    const block = (reason: string) => {
      item.action = 'blocked'
      item.reason = reason
    }

    if (!column.id || !column.internalName) {
      block('The column has no ID or internal name in the file.')
      continue
    }
    if (siteFieldsById.has(column.id)) {
      item.action = 'exists'
      item.reason = 'Already on this site. Updating existing columns comes in a later version.'
      continue
    }
    const sameName = siteFieldNames.get(column.internalName.toLowerCase())
    if (sameName) {
      item.action = 'conflict'
      item.reason = `Another column ("${sameName.title}", ID ${sameName.id}) already uses the internal name ${column.internalName}.`
      continue
    }

    const resolved = resolveTokens(column.schemaXml, ctx)
    if (resolved.missing.length) {
      block(`Needs ${resolved.missing.join(', ')}, which isn't on this site.`)
      continue
    }
    let schemaXml = resolved.text
    try {
      // Show the display name with its tokens filled in, e.g. {parameter:…}.
      item.name = parseXml(schemaXml).getAttribute('DisplayName') || item.name
    } catch {
      block("The column's XML can't be read.")
      continue
    }

    if (isTaxonomyKind(column.type as any)) {
      if (!ctx.taxonomy) {
        block("The term store couldn't be read, so managed metadata columns can't be created.")
        continue
      }
      schemaXml = bindTaxonomy(schemaXml, ctx.taxonomy)
      const note = NOTE_LINK(schemaXml)
      if (!note || !available.has(note)) {
        block("Its hidden note column isn't on this site and won't be created (it's missing from the file, unticked or blocked).")
        continue
      }
    }
    if (column.type === 'Lookup' || column.type === 'LookupMulti') {
      const listId = normalizeGuid(parseXml(schemaXml).getAttribute('List'))
      if (listId && !ctx.lists.some((l) => l.id === listId)) {
        block(`Its list (${listId}) isn't on this site. Lookups need the list to exist first.`)
        continue
      }
    }
    if (column.type === 'Calculated') {
      const unknown = formulaReferences(schemaXml).filter((name) => !availableTitles.has(name.toLowerCase()))
      if (unknown.length) {
        block(`Its formula uses ${unknown.map((n) => `[${n}]`).join(', ')}, which won't be on this site.`)
        continue
      }
    }
    item.schemaXml = schemaXml
    if (item.selected) {
      available.add(column.id)
      availableTitles.add(item.name.toLowerCase())
    }
  }

  // Content types: parents first (shorter IDs).
  const templateCts = [...template.contentTypes].sort((a, b) => a.id.length - b.id.length)
  const availableCts = new Set(schema.contentTypes.map((c) => c.id.toUpperCase()))
  for (const ct of templateCts) {
    const upper = ct.id.toUpperCase()
    const item: IPlanItem = {
      key: contentTypeKey(ct.id),
      kind: 'contentType',
      id: ct.id,
      name: ct.name,
      detail: ct.id,
      action: 'create',
      selected: !excluded.has(contentTypeKey(ct.id)),
      contentType: ct,
    }
    items.push(item)
    const block = (reason: string) => {
      item.action = 'blocked'
      item.reason = reason
    }
    if (!/^0x[0-9A-F]+$/i.test(ct.id) || !ct.name) {
      block('The content type has no valid ID or name in the file.')
      continue
    }
    if (siteCtsById.has(upper)) {
      item.action = 'exists'
      item.reason = 'Already on this site. Updating existing content types comes in a later version.'
      continue
    }
    const sameName = siteCtNames.get(ct.name.toLowerCase())
    if (sameName) {
      item.action = 'conflict'
      item.reason = `Another content type (${sameName.id}) already has the name "${ct.name}".`
      continue
    }
    // The ID names the direct parent: parent + "00" + GUID, or parent + two hex digits. It must be on the site or in the file.
    const parentId = directParentId(upper)
    const knownIds = new Set([...schema.contentTypes.map((c) => c.id.toUpperCase()), ...templateCts.map((c) => c.id.toUpperCase())])
    if (!parentId || !knownIds.has(parentId)) {
      block(
        parentId
          ? `Its parent content type 0x${parentId.slice(2)} (from the start of its ID) isn't on this site or in the file.`
          : "Its parent content type can't be worked out from its ID."
      )
      continue
    }
    if (!availableCts.has(parentId)) {
      const parentName = templateCts.find((c) => c.id.toUpperCase() === parentId)?.name ?? parentId
      block(`Its parent "${parentName}" won't be created (it's unticked or blocked).`)
      continue
    }
    item.parentId = parentId
    const missingColumns = ct.fieldRefs.filter((r) => !available.has(r.id))
    if (missingColumns.length) {
      block(`Uses ${missingColumns.map((r) => r.name || r.id).join(', ')}, which won't be on this site.`)
      continue
    }
    if (item.selected) availableCts.add(upper)
  }
  return items
}

// ---------------------------------------------------------------- apply

export type ApplyStatus = 'running' | 'done' | 'failed' | 'skipped'

async function must(run: RunRequests, requests: ISpRequest[]): Promise<ISpResponse[]> {
  const results = await run(requests, true)
  const failed = results.find((r) => !r.ok)
  if (failed || results.length < requests.length) throw new Error(failed?.error ?? 'The request did not run.')
  return results
}

const processQuery = (body: string, label: string): ISpRequest => ({
  method: 'POST',
  url: '_vti_bin/client.svc/ProcessQuery',
  csom: true,
  body,
  label,
})

/**
 * Creates the ticked "create" items in plan order. An item whose dependency failed is skipped.
 * onProgress gets each item's status and a message.
 */
export async function applyPlan(
  run: RunRequests,
  schema: ISiteSchema,
  plan: IPlanItem[],
  onProgress: (key: string, status: ApplyStatus, message?: string) => void
): Promise<{ done: number; failed: number; skipped: number }> {
  const counts = { done: 0, failed: 0, skipped: 0 }
  const failedIds = new Set<string>()
  /** Field links of content types created here, for the children that inherit them. */
  const createdLinks = new Map<string, string[]>()
  const columnIdsByTitle = new Map(plan.filter((i) => i.kind === 'column').map((i) => [i.name.toLowerCase(), i.id]))

  for (const item of plan.filter((i) => i.action === 'create' && i.selected)) {
    // Skip items whose dependencies failed in this run.
    const dependsOn: string[] = []
    if (item.kind === 'column' && item.schemaXml) {
      const note = NOTE_LINK(item.schemaXml)
      if (note) dependsOn.push(note)
      if (item.type === 'Calculated') {
        for (const name of formulaReferences(item.schemaXml)) {
          const id = columnIdsByTitle.get(name.toLowerCase())
          if (id) dependsOn.push(id)
        }
      }
    }
    if (item.kind === 'contentType') {
      dependsOn.push(...item.contentType!.fieldRefs.map((r) => r.id), item.parentId!.toUpperCase())
    }
    const failedDependency = dependsOn.find((id) => failedIds.has(id))
    if (failedDependency) {
      failedIds.add(item.kind === 'column' ? item.id : item.id.toUpperCase())
      counts.skipped++
      onProgress(item.key, 'skipped', 'Skipped: something it needs failed.')
      continue
    }

    onProgress(item.key, 'running')
    try {
      if (item.kind === 'column') {
        await must(run, [
          {
            method: 'POST',
            url: '_api/web/fields/CreateFieldAsXml',
            body: JSON.stringify({ parameters: { SchemaXml: item.schemaXml, Options: 8 } }),
            label: 'Create column',
          },
        ])
        counts.done++
        onProgress(item.key, 'done', 'Created.')
      } else {
        const message = await createImportedContentType(run, schema, item, createdLinks)
        counts.done++
        onProgress(item.key, 'done', message)
      }
    } catch (e: any) {
      failedIds.add(item.kind === 'column' ? item.id : item.id.toUpperCase())
      counts.failed++
      onProgress(item.key, 'failed', e?.message || String(e))
    }
  }
  return counts
}

async function createImportedContentType(
  run: RunRequests,
  schema: ISiteSchema,
  item: IPlanItem,
  createdLinks: Map<string, string[]>
): Promise<string> {
  const ct = item.contentType!
  const id = ct.id.toUpperCase().replace(/^0X/, '0x')
  await must(run, [processQuery(csom.createContentType({ id, name: ct.name, description: ct.description, group: ct.group }), 'Create content type')])

  // The parent's columns come along; add only the others.
  const parent = schema.contentTypes.find((c) => c.id.toUpperCase() === item.parentId)
  const inherited = new Set(parent ? parent.fieldLinks.map((l) => l.id) : createdLinks.get(item.parentId!) ?? [])
  const toAdd = ct.fieldRefs.filter((r) => !inherited.has(r.id)).map((r) => r.id)
  createdLinks.set(id.toUpperCase(), [...Array.from(inherited), ...toAdd])

  const notes: string[] = []
  const step = async (what: string, request: ISpRequest) => {
    try {
      await must(run, [request])
    } catch (e: any) {
      throw new Error(`Created, but ${what} failed: ${e?.message || e}`)
    }
  }
  if (toAdd.length) await step('adding its columns', processQuery(csom.addFieldLinks(schema.siteId, schema.webId, id, toAdd, false), 'Add columns'))
  const flagged = ct.fieldRefs.filter((r) => r.required || r.hidden)
  if (flagged.length) await step('setting required and hidden columns', processQuery(csom.setFieldLinkProperties(schema.siteId, schema.webId, id, flagged), 'Set required/hidden'))
  if (ct.fieldRefs.length > 1) {
    // Column order as in the file; not worth failing the item for.
    try {
      await must(run, [processQuery(csom.reorderFieldLinks(schema.siteId, schema.webId, id, ct.fieldRefs.map((r) => r.name)), 'Reorder')])
    } catch (e: any) {
      notes.push(`column order not applied (${e?.message || e})`)
    }
  }
  return notes.length ? `Created; ${notes.join('; ')}.` : `Created with ${toAdd.length} column${toAdd.length === 1 ? '' : 's'} added.`
}
