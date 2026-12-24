/**
 * Creating a site column or content type with an ID the user chooses.
 * Columns: REST CreateFieldAsXml (Options 8 keeps ID and internal name).
 * Content types: CSOM ContentTypes.Add with the ID, FieldLinks.Add, then Required/Hidden on the links.
 */
import * as csom from './csom'
import { normalizeGuid, parseXml, serializeXml } from './fieldSchema'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from './model'
import { normalizeSeparators } from './formulaHelp'
import { contentTypeXml } from './serialize'
import type { ISpRequest, ISpResponse, RunRequests } from './transport'

export type ColumnKind =
  | 'Text'
  | 'Note'
  | 'Number'
  | 'Currency'
  | 'Boolean'
  | 'DateTime'
  | 'Choice'
  | 'MultiChoice'
  | 'URL'
  | 'User'
  | 'UserMulti'
  | 'Calculated'
  | 'Lookup'
  | 'LookupMulti'
  | 'TaxonomyFieldType'
  | 'TaxonomyFieldTypeMulti'

export type CalculatedResult = 'Text' | 'Number' | 'Currency' | 'DateTime' | 'Boolean'

export const COLUMN_KINDS: { key: ColumnKind; text: string }[] = [
  { key: 'Text', text: 'Single line of text' },
  { key: 'Note', text: 'Multiple lines of text' },
  { key: 'Number', text: 'Number' },
  { key: 'Currency', text: 'Currency' },
  { key: 'Boolean', text: 'Yes/No' },
  { key: 'DateTime', text: 'Date and time' },
  { key: 'Choice', text: 'Choice' },
  { key: 'MultiChoice', text: 'Choice (multiple selections)' },
  { key: 'URL', text: 'Hyperlink or picture' },
  { key: 'User', text: 'Person or group' },
  { key: 'UserMulti', text: 'Person or group (multiple)' },
  { key: 'Calculated', text: 'Calculated (formula)' },
  { key: 'Lookup', text: 'Lookup (information from another list)' },
  { key: 'LookupMulti', text: 'Lookup (multiple values)' },
  { key: 'TaxonomyFieldType', text: 'Managed metadata' },
  { key: 'TaxonomyFieldTypeMulti', text: 'Managed metadata (multiple values)' },
]

export const isTaxonomyKind = (kind: ColumnKind) => kind === 'TaxonomyFieldType' || kind === 'TaxonomyFieldTypeMulti'

/** What every managed metadata column on the site points to. */
export interface ITaxonomyContext {
  /** Term store ID (the column's SspId). */
  sspId: string
  /** TaxonomyHiddenList in the root web, where used terms are cached. */
  hiddenListId: string
  rootWebId: string
  /** Web language, for ShowField="Term1033". */
  language: number
}

export interface ITermSetOption {
  id: string
  name: string
  group: string
  /** All names of the set, in every language. */
  names: string[]
  /** 'siteCollection' for the site collection's own group. */
  groupScope: string
  groupId: string
}

export async function readTaxonomyContext(run: RunRequests): Promise<ITaxonomyContext> {
  const [store, list, root, web] = await run(
    [
      { method: 'GET', url: '_api/v2.1/termStore?$select=id', label: 'term store' },
      { method: 'GET', url: "_api/site/rootweb/lists/getbytitle('TaxonomyHiddenList')?$select=Id", label: 'TaxonomyHiddenList' },
      { method: 'GET', url: '_api/site/rootweb?$select=Id', label: 'root web' },
      { method: 'GET', url: '_api/web?$select=Language', label: 'web' },
    ],
    false
  )
  const failed = [store, list, root, web].find((r) => !r?.ok)
  if (failed) throw new Error(`Could not read ${failed.label}: ${failed.error}`)
  return {
    sspId: normalizeGuid(store.data.id),
    hiddenListId: normalizeGuid(list.data.Id),
    rootWebId: normalizeGuid(root.data.Id),
    language: Number(web.data.Language) || 1033,
  }
}

export interface ITermGroup {
  id: string
  name: string
  /** 'global', 'system' or 'siteCollection'. */
  scope: string
}

/** Term groups the site can see, the site collection's own group included. */
export async function readTermGroups(run: RunRequests): Promise<ITermGroup[]> {
  const [groups] = await run([{ method: 'GET', url: '_api/v2.1/termStore/groups', label: 'term groups' }])
  if (!groups?.ok) throw new Error(`Could not read the term groups: ${groups?.error ?? 'no answer'}`)
  return ((groups.data.value || []) as any[]).map((g) => ({ id: g.id, name: g.displayName, scope: g.scope ?? '' }))
}

/** All term sets the site can use, by group (the site collection's own group included). */
export async function readTermSets(run: RunRequests): Promise<ITermSetOption[]> {
  const [groups] = await run([{ method: 'GET', url: '_api/v2.1/termStore/groups', label: 'term groups' }])
  if (!groups?.ok) throw new Error(`Could not read the term groups: ${groups?.error ?? 'no answer'}`)
  const list: any[] = groups.data.value || []
  const sets = await run(
    list.map((g) => ({ method: 'GET' as const, url: `_api/v2.1/termStore/groups/${g.id}/sets`, label: g.displayName })),
    false
  )
  const options: ITermSetOption[] = []
  sets.forEach((res, i) => {
    if (!res.ok) return
    for (const set of res.data.value || []) {
      const names: string[] = (set.localizedNames || []).map((n: any) => n.name)
      options.push({
        id: normalizeGuid(set.id),
        name: names[0] ?? set.id,
        group: list[i].displayName,
        names,
        groupScope: list[i].scope ?? '',
        groupId: list[i].id,
      })
    }
  })
  return options.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
}

/** The hidden note column that stores a managed metadata column's values as text. */
export const noteNameFor = (internalName: string) => `${internalName}TaxHTField0`

/** Column types a lookup can show from its list (as SharePoint's own form offers). */
const LOOKUP_SHOW_TYPES = new Set(['Text', 'Number', 'Integer', 'Counter', 'DateTime', 'Calculated'])

export interface ILookupTarget {
  internalName: string
  title: string
  type: string
}

/** The columns of a list that a lookup can show, Title first. */
export async function readLookupTargets(run: RunRequests, listId: string): Promise<ILookupTarget[]> {
  const [res] = await run([
    {
      method: 'GET',
      url: `_api/web/lists(guid'${normalizeGuid(listId)}')/fields?$select=InternalName,Title,TypeAsString,Hidden`,
      label: 'list columns',
    },
  ])
  if (!res?.ok) throw new Error(`Could not read the list's columns: ${res?.error ?? 'no answer'}`)
  return (res.data.value as any[])
    .filter((f) => LOOKUP_SHOW_TYPES.has(f.TypeAsString) && (!f.Hidden || f.InternalName === 'ID'))
    .map((f) => ({ internalName: f.InternalName, title: f.Title, type: f.TypeAsString }))
    .sort((a, b) => Number(b.internalName === 'Title') - Number(a.internalName === 'Title') || a.title.localeCompare(b.title))
}

export const CALCULATED_RESULTS: { key: CalculatedResult; text: string }[] = [
  { key: 'Text', text: 'Single line of text' },
  { key: 'Number', text: 'Number' },
  { key: 'Currency', text: 'Currency' },
  { key: 'DateTime', text: 'Date and time' },
  { key: 'Boolean', text: 'Yes/No' },
]

/** Column types a formula can refer to (as SharePoint allows). */
const FORMULA_TYPES = new Set(['Text', 'Number', 'Currency', 'DateTime', 'Boolean', 'Choice', 'Calculated', 'Integer'])

/** Site columns a formula can use: visible columns of a supported type. */
export const formulaColumns = (fields: ISiteColumn[]) =>
  fields.filter((f) => !f.hidden && FORMULA_TYPES.has(f.type)).sort((a, b) => a.title.localeCompare(b.title))

export interface IFormulaCheck {
  /** The formula with every reference written as [Display name], starting with "=". */
  formula: string
  /** Internal names of the columns it uses, for <FieldRefs>. */
  fieldRefs: string[]
  error?: string
  /** Allowed but unreliable, e.g. [ID]. */
  warnings: string[]
}

/** References SharePoint doesn't allow in calculated columns, with why. */
const NOT_ALLOWED: Record<string, string> = {
  today:
    "[Today] can't be used in a calculated column: it's only worked out when an item is saved, so it would go stale. Use a view filter like [Today] instead, or a Power Automate flow.",
  me: "[Me] can't be used in a calculated column. Use it in a view filter instead.",
}

/**
 * Resolves [references] in a formula to site columns by display name, else internal name.
 * Unknown or ambiguous references are an error; SharePoint checks the rest when creating.
 */
export function checkFormula(formula: string, fields: ISiteColumn[]): IFormulaCheck {
  const columns = formulaColumns(fields)
  const fieldRefs: string[] = []
  const problems: string[] = []
  const warnings: string[] = []
  let text = normalizeSeparators(formula.trim())
  if (text && !text.startsWith('=')) text = '=' + text
  const result = text.replace(/\[([^\]]+)\]/g, (whole, name: string) => {
    const lower = name.trim().toLowerCase()
    let matches = columns.filter((c) => c.title.toLowerCase() === lower)
    if (matches.length === 0) matches = columns.filter((c) => c.internalName.toLowerCase() === lower)
    if (matches.length === 0 && lower === 'id') {
      warnings.push('[ID] is empty when an item is first saved, so the formula only gets the right value after the item is edited again.')
      return whole
    }
    if (matches.length === 0) {
      problems.push(NOT_ALLOWED[lower] ?? `No column called [${name}].`)
      return whole
    }
    if (matches.length > 1) {
      problems.push(`More than one column is called [${name}].`)
      return whole
    }
    if (!fieldRefs.includes(matches[0].internalName)) fieldRefs.push(matches[0].internalName)
    return `[${matches[0].title}]`
  })
  return { formula: result, fieldRefs, error: problems[0], warnings }
}

export const CURRENCIES: { lcid: number; text: string }[] = [
  { lcid: 1033, text: '$ (United States)' },
  { lcid: 1035, text: '€ (Finland)' },
  { lcid: 1031, text: '€ (Germany)' },
  { lcid: 2057, text: '£ (United Kingdom)' },
  { lcid: 1053, text: 'kr (Sweden)' },
  { lcid: 1044, text: 'kr (Norway)' },
  { lcid: 1030, text: 'kr. (Denmark)' },
  { lcid: 1041, text: '¥ (Japan)' },
]

export interface IColumnDraft {
  id: string
  internalName: string
  displayName: string
  kind: ColumnKind
  group: string
  description: string
  required: boolean
  /** Text */
  maxLength: number
  /** Note */
  richText: boolean
  numLines: number
  /** Number and Currency; '' means not set. */
  min: string
  max: string
  decimals: string
  percentage: boolean
  currencyLcid: number
  /** Boolean */
  booleanDefault: boolean
  /** DateTime */
  dateOnly: boolean
  defaultToday: boolean
  /** Choice and MultiChoice */
  choices: string[]
  choiceFormat: 'Dropdown' | 'RadioButtons'
  fillIn: boolean
  choiceDefault: string
  /** URL */
  urlFormat: 'Hyperlink' | 'Image'
  /** User and UserMulti */
  allowGroups: boolean
  /** Calculated; number, currency and date options above apply to the result. */
  formula: string
  resultType: CalculatedResult
  /** Lookup and LookupMulti */
  lookupListId: string
  lookupShowField: string
  /** TaxonomyFieldType and TaxonomyFieldTypeMulti */
  termSetId: string
  /** Users can add new terms to the term set while editing. */
  allowFillIn: boolean
  /** Show the full path, e.g. Europe:Finland:Helsinki. */
  showPath: boolean
  /** ID of the hidden note column. */
  noteId: string
}

export const newGuid = () => crypto.randomUUID().toLowerCase()

export function newColumnDraft(): IColumnDraft {
  return {
    id: newGuid(),
    internalName: '',
    displayName: '',
    kind: 'Text',
    group: 'Custom Columns',
    description: '',
    required: false,
    maxLength: 255,
    richText: false,
    numLines: 6,
    min: '',
    max: '',
    decimals: '',
    percentage: false,
    currencyLcid: 1033,
    booleanDefault: false,
    dateOnly: true,
    defaultToday: false,
    choices: ['Choice 1', 'Choice 2', 'Choice 3'],
    choiceFormat: 'Dropdown',
    fillIn: false,
    choiceDefault: '',
    urlFormat: 'Hyperlink',
    allowGroups: false,
    formula: '',
    resultType: 'Text',
    lookupListId: '',
    lookupShowField: 'Title',
    termSetId: '',
    allowFillIn: false,
    showPath: false,
    noteId: newGuid(),
  }
}

/** An internal name from a display name: ASCII letters, digits and underscores, at most 32 characters. */
export function internalNameFrom(displayName: string): string {
  const ascii = displayName.normalize('NFD').replace(/[̀-ͯ]/g, '')
  const words = ascii.split(/[^A-Za-z0-9]+/).filter(Boolean)
  let name = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  if (/^[0-9]/.test(name)) name = 'Col' + name
  return name.slice(0, 32)
}

const isNumber = (v: string) => v.trim() !== '' && !isNaN(Number(v))

/**
 * Field SchemaXml for a draft. A calculated column needs the site columns to resolve its formula;
 * a lookup needs the web ID of its list.
 */
export function buildFieldXml(d: IColumnDraft, fields: ISiteColumn[] = [], webId = '', taxonomy?: ITaxonomyContext): string {
  const doc = document.implementation.createDocument(null, 'Field', null)
  const field = doc.documentElement
  const set = (name: string, value: string | number | boolean) =>
    field.setAttribute(name, typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value))
  const child = (name: string, text?: string) => {
    const el = doc.createElement(name)
    if (text !== undefined) el.textContent = text
    field.appendChild(el)
    return el
  }

  set('ID', `{${normalizeGuid(d.id) || d.id}}`)
  set('Type', d.kind)
  set('Name', d.internalName)
  set('StaticName', d.internalName)
  set('DisplayName', d.displayName)
  set('Group', d.group)
  if (d.description) set('Description', d.description)
  set('Required', d.kind !== 'Calculated' && d.required)

  const numberOptions = (kind: 'Number' | 'Currency') => {
    if (isNumber(d.min)) set('Min', d.min.trim())
    if (isNumber(d.max)) set('Max', d.max.trim())
    if (isNumber(d.decimals)) set('Decimals', d.decimals.trim())
    if (kind === 'Number' && d.percentage) set('Percentage', true)
    if (kind === 'Currency') set('LCID', d.currencyLcid)
  }

  switch (d.kind) {
    case 'Calculated': {
      const check = checkFormula(d.formula, fields)
      set('ResultType', d.resultType)
      set('ReadOnly', true)
      if (d.resultType === 'Number' || d.resultType === 'Currency') {
        if (isNumber(d.decimals)) set('Decimals', d.decimals.trim())
        if (d.resultType === 'Number' && d.percentage) set('Percentage', true)
        if (d.resultType === 'Currency') set('LCID', d.currencyLcid)
      }
      if (d.resultType === 'DateTime') set('Format', d.dateOnly ? 'DateOnly' : 'DateTime')
      child('Formula', check.formula)
      if (check.fieldRefs.length) {
        const refs = child('FieldRefs')
        for (const name of check.fieldRefs) {
          const ref = doc.createElement('FieldRef')
          ref.setAttribute('Name', name)
          refs.appendChild(ref)
        }
      }
      break
    }
    case 'TaxonomyFieldType':
    case 'TaxonomyFieldTypeMulti':
      set('ShowField', `Term${taxonomy?.language ?? 1033}`)
      set('Mult', d.kind === 'TaxonomyFieldTypeMulti')
      if (d.kind === 'TaxonomyFieldTypeMulti') set('Sortable', false)
      set('List', `{${taxonomy?.hiddenListId ?? '00000000-0000-0000-0000-000000000000'}}`)
      set('WebId', `{${taxonomy?.rootWebId ?? '00000000-0000-0000-0000-000000000000'}}`)
      child('Default', '')
      break
    case 'Lookup':
    case 'LookupMulti':
      set('List', `{${normalizeGuid(d.lookupListId)}}`)
      if (webId) set('WebId', `{${normalizeGuid(webId)}}`)
      set('ShowField', d.lookupShowField)
      if (d.kind === 'LookupMulti') set('Mult', true)
      break
    case 'Text':
      set('MaxLength', d.maxLength)
      break
    case 'Note':
      set('NumLines', d.numLines)
      set('RichText', d.richText)
      if (d.richText) set('RichTextMode', 'FullHtml')
      break
    case 'Number':
    case 'Currency':
      numberOptions(d.kind)
      break
    case 'Boolean':
      child('Default', d.booleanDefault ? '1' : '0')
      break
    case 'DateTime':
      set('Format', d.dateOnly ? 'DateOnly' : 'DateTime')
      if (d.defaultToday) child('Default', '[today]')
      break
    case 'Choice':
    case 'MultiChoice': {
      if (d.kind === 'Choice') set('Format', d.choiceFormat)
      set('FillInChoice', d.fillIn)
      const choices = child('CHOICES')
      for (const c of d.choices) {
        const el = doc.createElement('CHOICE')
        el.textContent = c
        choices.appendChild(el)
      }
      if (d.choiceDefault && d.choices.includes(d.choiceDefault)) child('Default', d.choiceDefault)
      break
    }
    case 'URL':
      set('Format', d.urlFormat)
      break
    case 'User':
    case 'UserMulti':
      set('List', 'UserInfo')
      set('ShowField', 'ImnName')
      set('UserSelectionMode', d.allowGroups ? 'PeopleAndGroups' : 'PeopleOnly')
      set('UserSelectionScope', 0)
      if (d.kind === 'UserMulti') set('Mult', true)
      break
  }
  const xml = serializeXml(field)
  return isTaxonomyKind(d.kind) ? xml.replace(/<\/Field>$/, taxonomyCustomization(d, taxonomy) + '</Field>') : xml
}

/** The <Customization> SharePoint expects on a managed metadata column, as it writes it itself. */
function taxonomyCustomization(d: IColumnDraft, taxonomy?: ITaxonomyContext): string {
  const value = (type: string, v: string) =>
    `<Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:${type}" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">${v}</Value>`
  const prop = (name: string, type: string, v: string) => `<Property><Name>${name}</Name>${value(type, v)}</Property>`
  return (
    '<Customization><ArrayOfProperty>' +
    prop('SspId', 'string', taxonomy?.sspId ?? '') +
    prop('TermSetId', 'string', normalizeGuid(d.termSetId)) +
    prop('AnchorId', 'string', '00000000-0000-0000-0000-000000000000') +
    prop('TextField', 'string', `{${normalizeGuid(d.noteId)}}`) +
    prop('IsPathRendered', 'boolean', String(d.showPath)) +
    prop('IsKeyword', 'boolean', 'false') +
    prop('Open', 'boolean', String(d.allowFillIn)) +
    prop('CreateValuesInEditForm', 'boolean', String(d.allowFillIn)) +
    '</ArrayOfProperty></Customization>'
  )
}

/** The hidden note column for a managed metadata draft. */
export function buildNoteXml(d: IColumnDraft): string {
  const doc = document.implementation.createDocument(null, 'Field', null)
  const field = doc.documentElement
  const name = noteNameFor(d.internalName)
  const attrs: [string, string][] = [
    ['ID', `{${normalizeGuid(d.noteId)}}`],
    ['Type', 'Note'],
    ['Name', name],
    ['StaticName', name],
    ['DisplayName', `${d.displayName}_0`],
    ['Group', d.group],
    ['Hidden', 'TRUE'],
    ['CanToggleHidden', 'TRUE'],
    ['ShowInViewForms', 'FALSE'],
    ['Required', 'FALSE'],
  ]
  for (const [k, v] of attrs) field.setAttribute(k, v)
  return serializeXml(field)
}

export type DraftErrors = Partial<Record<keyof IColumnDraft, string>>

/** With editing, the column already exists: its internal name, ID, note column and lookup list are locked and not checked. */
export function validateColumn(d: IColumnDraft, schema: ISiteSchema, editing = false): DraftErrors {
  const e: DraftErrors = {}
  if (!d.displayName.trim()) e.displayName = 'Enter a display name.'
  else if (d.displayName.length > 255) e.displayName = 'At most 255 characters.'
  if (editing) {
    validateOptions(d, schema, e, true)
    return e
  }

  if (!d.internalName) e.internalName = 'Enter an internal name.'
  else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(d.internalName))
    e.internalName = 'Use letters, digits and underscores only, starting with a letter or underscore.'
  else if (d.internalName.length > 32) e.internalName = 'At most 32 characters.'
  else if (schema.fields.some((f) => f.internalName.toLowerCase() === d.internalName.toLowerCase()))
    e.internalName = 'A column with this internal name already exists.'

  const id = normalizeGuid(d.id)
  if (!id || id.length !== d.id.replace(/[{}]/g, '').trim().length) e.id = 'Enter a GUID, e.g. 3f2b…-…'
  else if (schema.fields.some((f) => f.id === id)) e.id = 'A column with this ID already exists.'

  validateOptions(d, schema, e, false)
  return e
}

function validateOptions(d: IColumnDraft, schema: ISiteSchema, e: DraftErrors, editing: boolean) {
  if (!d.group.trim()) e.group = 'Enter a group.'

  if (d.kind === 'Text' && !(d.maxLength >= 1 && d.maxLength <= 255)) e.maxLength = 'Between 1 and 255.'
  if (d.kind === 'Note' && !(d.numLines >= 1 && d.numLines <= 1000)) e.numLines = 'Between 1 and 1000.'
  if (d.kind === 'Number' || d.kind === 'Currency') {
    if (d.min.trim() && !isNumber(d.min)) e.min = 'Enter a number.'
    if (d.max.trim() && !isNumber(d.max)) e.max = 'Enter a number.'
    if (isNumber(d.min) && isNumber(d.max) && Number(d.min) > Number(d.max)) e.max = 'Must be at least the minimum.'
    if (d.decimals.trim() && !/^[0-5]$/.test(d.decimals.trim())) e.decimals = 'From 0 to 5.'
  }
  if (isTaxonomyKind(d.kind) && !editing) {
    if (!normalizeGuid(d.termSetId)) e.termSetId = 'Pick a term set.'
    const noteId = normalizeGuid(d.noteId)
    if (!noteId) e.noteId = 'Enter a GUID.'
    else if (noteId === normalizeGuid(d.id) || schema.fields.some((f) => f.id === noteId)) e.noteId = 'A column with this ID already exists.'
    if (d.internalName && schema.fields.some((f) => f.internalName.toLowerCase() === noteNameFor(d.internalName).toLowerCase()))
      e.internalName = `The hidden note column ${noteNameFor(d.internalName)} already exists.`
  }
  if (d.kind === 'Lookup' || d.kind === 'LookupMulti') {
    const listId = normalizeGuid(d.lookupListId)
    if (!listId) e.lookupListId = 'Pick the list to get information from.'
    else if (!editing && !schema.lists.some((l) => l.id === listId)) e.lookupListId = "That list isn't on this site."
    if (!d.lookupShowField) e.lookupShowField = 'Pick the column to show.'
  }
  if (d.kind === 'Calculated') {
    if (!d.formula.trim()) e.formula = 'Enter a formula, e.g. =[Start date]+7'
    else {
      const check = checkFormula(d.formula, schema.fields)
      if (check.error) e.formula = check.error
    }
    if (d.decimals.trim() && !/^[0-5]$/.test(d.decimals.trim())) e.decimals = 'From 0 to 5.'
  }
  if (d.kind === 'Choice' || d.kind === 'MultiChoice') {
    if (d.choices.length === 0) e.choices = 'Enter at least one choice.'
    else if (new Set(d.choices).size !== d.choices.length) e.choices = 'Each choice can appear only once.'
    else if (d.choices.some((c) => c.length > 255)) e.choices = 'A choice can have at most 255 characters.'
  }
}

/**
 * A draft prefilled from an existing column: for "copy" with a new ID and name, for "edit" as it is.
 * Null for types this form doesn't support.
 */
export function draftFromSchema(schemaXml: string, schema: ISiteSchema, mode: 'copy' | 'edit' = 'copy'): IColumnDraft | null {
  let f: Element
  try {
    f = parseXml(schemaXml)
  } catch {
    return null
  }
  const attr = (name: string) => f.getAttribute(name) ?? ''
  const isTrue = (name: string) => attr(name).toUpperCase() === 'TRUE'
  const type = attr('Type')
  const kind = ((type === 'User' || type === 'Lookup') && isTrue('Mult') ? type + 'Multi' : type) as ColumnKind
  if (!COLUMN_KINDS.some((k) => k.key === kind)) return null
  // A dependent lookup (extra column shown from the list) belongs to its primary lookup.
  if ((kind === 'Lookup' || kind === 'LookupMulti') && attr('FieldRef')) return null

  const d = newColumnDraft()
  d.kind = kind
  if (mode === 'edit') {
    d.id = normalizeGuid(attr('ID'))
    d.displayName = attr('DisplayName')
    d.internalName = attr('Name') || attr('StaticName')
    d.group = attr('Group')
  } else {
    d.displayName = `${attr('DisplayName')} (copy)`
    d.internalName = uniqueInternalName(internalNameFrom(d.displayName), schema)
    d.group = attr('Group') || d.group
  }
  d.description = attr('Description')
  d.required = isTrue('Required')
  const defaultText = Array.from(f.children).find((c) => c.tagName === 'Default')?.textContent ?? ''

  if (attr('MaxLength')) d.maxLength = Number(attr('MaxLength')) || 255
  if (attr('NumLines')) d.numLines = Number(attr('NumLines')) || 6
  d.richText = isTrue('RichText')
  d.min = attr('Min')
  d.max = attr('Max')
  d.decimals = attr('Decimals')
  d.percentage = isTrue('Percentage')
  if (attr('LCID')) d.currencyLcid = Number(attr('LCID')) || 1033
  d.booleanDefault = defaultText === '1'
  if (kind === 'DateTime') d.dateOnly = attr('Format') !== 'DateTime'
  d.defaultToday = defaultText === '[today]'
  if (kind === 'Choice' || kind === 'MultiChoice') {
    d.choices = Array.from(f.getElementsByTagName('CHOICE')).map((c) => c.textContent ?? '')
    d.choiceFormat = attr('Format') === 'RadioButtons' ? 'RadioButtons' : 'Dropdown'
    d.fillIn = isTrue('FillInChoice')
    d.choiceDefault = defaultText
  }
  if (kind === 'URL') d.urlFormat = attr('Format') === 'Image' ? 'Image' : 'Hyperlink'
  d.allowGroups = attr('UserSelectionMode') === 'PeopleAndGroups' || attr('UserSelectionMode') === '1'
  if (isTaxonomyKind(kind)) {
    const property = (name: string) =>
      Array.from(f.getElementsByTagName('Property')).find((p) => p.getElementsByTagName('Name')[0]?.textContent === name)?.getElementsByTagName('Value')[0]
        ?.textContent ?? ''
    d.termSetId = normalizeGuid(property('TermSetId'))
    d.allowFillIn = property('Open').toLowerCase() === 'true'
    d.showPath = property('IsPathRendered').toLowerCase() === 'true'
    if (mode === 'edit') d.noteId = normalizeGuid(property('TextField'))
  }
  if (kind === 'Lookup' || kind === 'LookupMulti') {
    d.lookupListId = normalizeGuid(attr('List'))
    d.lookupShowField = attr('ShowField') || 'Title'
  }
  if (kind === 'Calculated') {
    d.formula = Array.from(f.children).find((c) => c.tagName === 'Formula')?.textContent ?? ''
    const result = attr('ResultType') as CalculatedResult
    d.resultType = CALCULATED_RESULTS.some((r) => r.key === result) ? result : 'Text'
    d.dateOnly = attr('Format') !== 'DateTime'
    d.required = false
  }
  return d
}

export function uniqueInternalName(base: string, schema: ISiteSchema): string {
  const used = new Set(schema.fields.map((f) => f.internalName.toLowerCase()))
  const root = (base || 'Column').slice(0, 30)
  if (!used.has(root.toLowerCase())) return root
  for (let i = 2; ; i++) {
    const name = `${root.slice(0, 32 - String(i).length)}${i}`
    if (!used.has(name.toLowerCase())) return name
  }
}

// ---------------------------------------------------------------- editing a column

export interface IColumnChange {
  /** Attribute or element name, e.g. DisplayName or CHOICES. */
  name: string
  before: string
  after: string
}

/** Never changed by an edit: identity, type and what ties the column to its list or term store. */
const LOCKED_ATTRIBUTES = new Set(['ID', 'Type', 'Name', 'StaticName', 'List', 'WebId', 'Mult', 'Sortable', 'ReadOnly', 'ShowField'])
const EDITABLE_CHILDREN = ['Default', 'CHOICES', 'Formula', 'FieldRefs']
const TAXONOMY_PROPERTIES = ['Open', 'CreateValuesInEditForm', 'IsPathRendered']

const directChildren = (el: Element, name: string) => Array.from(el.children).filter((c) => c.tagName === name)
const describeElements = (els: Element[]) =>
  els
    .map((el) =>
      el.tagName === 'CHOICES'
        ? Array.from(el.getElementsByTagName('CHOICE')).map((c) => c.textContent).join(', ')
        : el.tagName === 'FieldRefs'
          ? Array.from(el.getElementsByTagName('FieldRef')).map((r) => r.getAttribute('Name')).join(', ')
          : el.textContent ?? ''
    )
    .join(' ')
const taxonomyValue = (field: Element, name: string) =>
  Array.from(field.getElementsByTagName('Property'))
    .find((p) => p.getElementsByTagName('Name')[0]?.textContent === name)
    ?.getElementsByTagName('Value')[0]

/**
 * The column's SchemaXml with the edits applied. Only what the form changed is written; every other
 * attribute and element (SourceID, Version, Indexed, CustomFormatter, …) stays as SharePoint has it.
 * To find the changes, the form's XML for the column as it was is compared with the form's XML for the draft.
 */
export function editColumnXml(originalXml: string, d: IColumnDraft, schema: ISiteSchema): { schemaXml: string; changes: IColumnChange[] } {
  const start = draftFromSchema(originalXml, schema, 'edit')
  if (!start) throw new Error("This column's type can't be edited here.")
  const target = parseXml(originalXml)
  const before = parseXml(buildFieldXml(start, schema.fields, schema.webId))
  const after = parseXml(buildFieldXml({ ...d, kind: start.kind }, schema.fields, schema.webId))
  const isLookup = start.kind === 'Lookup' || start.kind === 'LookupMulti'
  // ShowField is locked except for the column a lookup shows.
  const locked = (name: string) => LOCKED_ATTRIBUTES.has(name) && !(name === 'ShowField' && isLookup)
  const changes: IColumnChange[] = []

  Array.from(new Set([...before.getAttributeNames(), ...after.getAttributeNames()])).forEach((name) => {
    if (locked(name)) return
    const now = after.getAttribute(name)
    if (before.getAttribute(name) === now) return
    changes.push({ name, before: target.getAttribute(name) ?? '', after: now ?? '' })
    if (now === null) target.removeAttribute(name)
    else target.setAttribute(name, now)
  })

  for (const name of EDITABLE_CHILDREN) {
    const now = directChildren(after, name)
    if (directChildren(before, name).map(serializeXml).join('') === now.map(serializeXml).join('')) continue
    const old = directChildren(target, name)
    changes.push({ name, before: describeElements(old), after: describeElements(now) })
    const anchor = old.length ? old[old.length - 1].nextSibling : null
    old.forEach((el) => target.removeChild(el))
    now.forEach((el) => target.insertBefore(target.ownerDocument.importNode(el, true), anchor))
  }

  if (isTaxonomyKind(start.kind)) {
    for (const name of TAXONOMY_PROPERTIES) {
      const now = taxonomyValue(after, name)?.textContent?.trim()
      const value = taxonomyValue(target, name)
      if (taxonomyValue(before, name)?.textContent?.trim() === now || now === undefined || !value) continue
      changes.push({ name, before: value.textContent?.trim() ?? '', after: now })
      value.textContent = now
    }
  }
  return { schemaXml: serializeXml(target), changes }
}

/** Saves an edited column; with push, lists and libraries using it get the change too. */
export async function updateColumn(run: RunRequests, schema: ISiteSchema, fieldId: string, schemaXml: string, push: boolean): Promise<void> {
  await must(run, [
    {
      method: 'POST',
      url: '_vti_bin/client.svc/ProcessQuery',
      csom: true,
      body: csom.updateFieldSchemaAndPush(schema.siteId, schema.webId, normalizeGuid(fieldId), schemaXml, push),
      label: 'Save column',
    },
  ])
}

// ---------------------------------------------------------------- content types

export interface IContentTypeColumn {
  id: string
  internalName: string
  title: string
  required: boolean
  hidden: boolean
}

export interface IContentTypeDraft {
  id: string
  name: string
  description: string
  group: string
  parentId: string
  /** Columns added on top of the parent's, in order. */
  columns: IContentTypeColumn[]
}

/** Child ID: the parent's ID + "00" + a new GUID without dashes. */
export const newContentTypeId = (parentId: string) => parentId + '00' + newGuid().replace(/-/g, '').toUpperCase()

export function newContentTypeDraft(parentId = '0x01'): IContentTypeDraft {
  return { id: newContentTypeId(parentId), name: '', description: '', group: 'Custom Content Types', parentId, columns: [] }
}

/** A draft copying an existing content type: same parent and own columns, new ID and name. */
export function contentTypeDraftFrom(ct: IContentTypeInfo, schema: ISiteSchema): IContentTypeDraft {
  const parent = findParent(ct.id, schema.contentTypes)
  const parentId = parent?.id ?? ct.id.slice(0, -2)
  const inherited = new Set(parent?.fieldLinks.map((l) => l.id) ?? [])
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]))
  const names = new Set(schema.contentTypes.map((c) => c.name.toLowerCase()))
  let name = `${ct.name} (copy)`
  for (let i = 2; names.has(name.toLowerCase()); i++) name = `${ct.name} (copy ${i})`
  return {
    id: newContentTypeId(parentId),
    name,
    description: ct.description,
    group: ct.group,
    parentId,
    columns: ct.fieldLinks
      .filter((l) => !inherited.has(l.id) && fieldsById.has(l.id))
      .map((l) => ({ id: l.id, internalName: l.name, title: fieldsById.get(l.id)!.title, required: l.required, hidden: l.hidden })),
  }
}

/** The closest content type in the list whose ID is a prefix of this one. */
export function findParent(id: string, contentTypes: IContentTypeInfo[]): IContentTypeInfo | undefined {
  const upper = id.toUpperCase()
  return contentTypes
    .filter((p) => p.id.length < id.length && upper.startsWith(p.id.toUpperCase()))
    .sort((a, b) => b.id.length - a.id.length)[0]
}

/**
 * The draft as a PnP template <pnp:ContentType>: the parent's columns, then the added ones,
 * as the content type will have them after it's created.
 */
export function contentTypePreviewXml(d: IContentTypeDraft, schema: ISiteSchema): string {
  const parent = schema.contentTypes.find((c) => c.id.toUpperCase() === d.parentId.toUpperCase())
  const added = new Set(d.columns.map((c) => c.id))
  return contentTypeXml({
    id: d.id.trim(),
    name: d.name.trim(),
    description: d.description,
    group: d.group.trim(),
    hidden: false,
    sealed: false,
    readOnly: false,
    newFormUrl: '',
    editFormUrl: '',
    displayFormUrl: '',
    documentTemplate: '',
    fieldLinks: [
      ...(parent?.fieldLinks ?? []).filter((l) => !added.has(l.id)),
      ...d.columns.map((c) => ({ id: c.id, name: c.internalName, required: c.required, hidden: c.hidden })),
    ],
    builtIn: false,
    fromHub: false,
    schemaXml: '',
  })
}

export type ContentTypeErrors = Partial<Record<'id' | 'name' | 'group' | 'parentId', string>>

/** With editingId, the content type exists: its ID and parent are locked and not checked. */
export function validateContentType(d: IContentTypeDraft, schema: ISiteSchema, editingId?: string): ContentTypeErrors {
  const e: ContentTypeErrors = {}
  const name = d.name.trim()
  if (!name) e.name = 'Enter a name.'
  else if (name.length > 128) e.name = 'At most 128 characters.'
  else if (/[\\/:*?"#%<>{}|~&]/.test(name)) e.name = 'These characters are not allowed: \\ / : * ? " # % < > { } | ~ &'
  else if (schema.contentTypes.some((c) => c.id !== editingId && c.name.toLowerCase() === name.toLowerCase()))
    e.name = 'A content type with this name already exists.'
  if (editingId) {
    if (!d.group.trim()) e.group = 'Enter a group.'
    return e
  }

  if (!schema.contentTypes.some((c) => c.id.toUpperCase() === d.parentId.toUpperCase())) e.parentId = 'Pick a parent content type.'

  const id = d.id.trim().toUpperCase().replace(/^0X/, '0x')
  const parent = d.parentId.toUpperCase().replace(/^0X/, '0x')
  const rest = id.slice(parent.length)
  if (!/^0x[0-9A-F]+$/.test(id)) e.id = 'Use 0x followed by hexadecimal digits.'
  else if (!e.parentId && !id.startsWith(parent)) e.id = "The ID must start with the parent's ID."
  else if (!e.parentId && !/^(00[0-9A-F]{32}|(?!00)[0-9A-F]{2})$/.test(rest))
    e.id = "After the parent's ID, add 00 and 32 hexadecimal digits (a GUID without dashes)."
  else if (id.length > 512) e.id = 'At most 512 characters.'
  else if (schema.contentTypes.some((c) => c.id.toUpperCase() === id.toUpperCase())) e.id = 'A content type with this ID already exists.'

  if (!d.group.trim()) e.group = 'Enter a group.'
  return e
}

// ---------------------------------------------------------------- writing

async function must(run: RunRequests, requests: ISpRequest[]): Promise<ISpResponse[]> {
  const results = await run(requests, true)
  const failed = results.find((r) => !r.ok)
  if (failed || results.length < requests.length) throw new Error(failed?.error ?? `${failed?.label ?? 'Request'} did not run.`)
  return results
}

/** Creates the column and checks that SharePoint kept the ID and internal name. */
export async function createColumn(
  run: RunRequests,
  d: IColumnDraft,
  fields: ISiteColumn[] = [],
  webId = '',
  taxonomy?: ITaxonomyContext
): Promise<{ id: string; internalName: string }> {
  const id = normalizeGuid(d.id)
  if (isTaxonomyKind(d.kind)) {
    if (!taxonomy) throw new Error('The term store details are not loaded yet.')
    await must(run, [
      {
        method: 'POST',
        url: '_api/web/fields/CreateFieldAsXml',
        body: JSON.stringify({ parameters: { SchemaXml: buildNoteXml(d), Options: 8 } }),
        label: 'Create note column',
      },
    ])
    try {
      await must(run, [
        {
          method: 'POST',
          url: '_api/web/fields/CreateFieldAsXml',
          body: JSON.stringify({ parameters: { SchemaXml: buildFieldXml(d, fields, webId, taxonomy), Options: 8 } }),
          label: 'Create column',
        },
      ])
    } catch (e) {
      await run([{ method: 'DELETE', url: `_api/web/fields(guid'${normalizeGuid(d.noteId)}')`, label: 'Remove note column' }], false)
      throw e
    }
    const [read] = await must(run, [{ method: 'GET', url: `_api/web/fields(guid'${id}')`, label: 'Read column' }])
    if (read.data?.IsTermSetValid === false)
      throw new Error(`The column was created, but SharePoint says its term set isn't valid. Check it in site settings.`)
    return { id: normalizeGuid(read.data?.Id), internalName: read.data?.InternalName }
  }
  await must(run, [
    {
      method: 'POST',
      url: '_api/web/fields/CreateFieldAsXml',
      body: JSON.stringify({ parameters: { SchemaXml: buildFieldXml(d, fields, webId), Options: 8 } }),
      label: 'Create column',
    },
  ])
  const [read] = await must(run, [{ method: 'GET', url: `_api/web/fields(guid'${id}')?$select=Id,InternalName`, label: 'Read column' }])
  return { id: normalizeGuid(read.data?.Id), internalName: read.data?.InternalName }
}

/**
 * Creates the content type, links its columns, then sets Required/Hidden. If a later step fails,
 * the error says the content type exists but is incomplete.
 */
export async function createContentType(run: RunRequests, schema: ISiteSchema, d: IContentTypeDraft): Promise<{ id: string }> {
  const id = d.id.trim().toUpperCase().replace(/^0X/, '0x')
  await must(run, [
    {
      method: 'POST',
      url: '_vti_bin/client.svc/ProcessQuery',
      csom: true,
      body: csom.createContentType({ id, name: d.name.trim(), description: d.description, group: d.group.trim() }),
      label: 'Create content type',
    },
  ])
  const [read] = await must(run, [{ method: 'GET', url: `_api/web/contenttypes('${id}')?$select=StringId`, label: 'Read content type' }])
  if (String(read.data?.StringId).toUpperCase() !== id.toUpperCase())
    throw new Error(`SharePoint created the content type with ID ${read.data?.StringId} instead of ${id}.`)

  const incomplete = (step: string, e: any) =>
    new Error(`Content type "${d.name}" was created, but ${step} failed: ${e?.message || e}. Fix it in site settings or delete it and try again.`)

  if (d.columns.length) {
    try {
      await must(run, [
        {
          method: 'POST',
          url: '_vti_bin/client.svc/ProcessQuery',
          csom: true,
          body: csom.addFieldLinks(schema.siteId, schema.webId, id, d.columns.map((c) => c.id), false),
          label: 'Add columns',
        },
      ])
    } catch (e) {
      throw incomplete('adding its columns', e)
    }
    const flagged = d.columns.filter((c) => c.required || c.hidden)
    if (flagged.length) {
      try {
        await must(run, [
          {
            method: 'POST',
            url: '_vti_bin/client.svc/ProcessQuery',
            csom: true,
            body: csom.setFieldLinkProperties(schema.siteId, schema.webId, id, flagged),
            label: 'Set required and hidden',
          },
        ])
      } catch (e) {
        throw incomplete('setting required and hidden columns', e)
      }
    }
  }
  return { id }
}

// ---------------------------------------------------------------- editing a content type

/** SharePoint's own ContentType link is on every content type; the edit form leaves it alone. */
const isSystemLink = (name: string) => name === 'ContentType'

/** A draft of an existing content type, with all its columns (inherited ones too), for editing. */
export function contentTypeEditDraft(ct: IContentTypeInfo, schema: ISiteSchema): IContentTypeDraft {
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]))
  return {
    id: ct.id,
    name: ct.name,
    description: ct.description,
    group: ct.group,
    parentId: findParent(ct.id, schema.contentTypes)?.id ?? '',
    columns: ct.fieldLinks
      .filter((l) => !isSystemLink(l.name))
      .map((l) => ({ id: l.id, internalName: l.name, title: fieldsById.get(l.id)?.title ?? l.name, required: l.required, hidden: l.hidden })),
  }
}

export interface IContentTypeEdit {
  /** For people, e.g. 'Name: "A" → "B"' or 'Add column Budget'. */
  changes: string[]
  /** Set when the name, description or group changed. */
  properties?: { name: string; description: string; group: string }
  removed: string[]
  added: string[]
  /** Required and Hidden for links that changed, and for added links that have either. */
  flags: { id: string; required: boolean; hidden: boolean }[]
  /** Internal names in the new order, when the order changed. */
  order?: string[]
}

/** What saving the draft changes on the content type. */
export function contentTypeEdit(ct: IContentTypeInfo, d: IContentTypeDraft): IContentTypeEdit {
  const changes: string[] = []
  const name = d.name.trim()
  const group = d.group.trim()
  const quote = (v: string) => (v ? `"${v}"` : '(none)')
  if (name !== ct.name) changes.push(`Name: ${quote(ct.name)} → ${quote(name)}`)
  if (d.description !== ct.description) changes.push(`Description: ${quote(ct.description)} → ${quote(d.description)}`)
  if (group !== ct.group) changes.push(`Group: ${quote(ct.group)} → ${quote(group)}`)
  const properties = changes.length ? { name, description: d.description, group } : undefined

  const current = ct.fieldLinks.filter((l) => !isSystemLink(l.name))
  const currentById = new Map(current.map((l) => [l.id, l]))
  const draftIds = new Set(d.columns.map((c) => c.id))
  const removed = current.filter((l) => !draftIds.has(l.id))
  const added = d.columns.filter((c) => !currentById.has(c.id))
  removed.forEach((l) => changes.push(`Remove column ${l.name}`))
  added.forEach((c) => changes.push(`Add column ${c.title}${c.required ? ' (required)' : ''}${c.hidden ? ' (hidden)' : ''}`))

  const flags: IContentTypeEdit['flags'] = []
  for (const c of d.columns) {
    const link = currentById.get(c.id)
    if (!link) {
      if (c.required || c.hidden) flags.push({ id: c.id, required: c.required, hidden: c.hidden })
      continue
    }
    if (link.required === c.required && link.hidden === c.hidden) continue
    flags.push({ id: c.id, required: c.required, hidden: c.hidden })
    if (link.required !== c.required) changes.push(`${c.title}: ${c.required ? 'required' : 'optional'}`)
    if (link.hidden !== c.hidden) changes.push(`${c.title}: ${c.hidden ? 'hidden' : 'shown'}`)
  }

  // Added columns go last; a reorder is needed when the draft's order differs from that.
  const expected = [...current.filter((l) => draftIds.has(l.id)).map((l) => l.id), ...added.map((c) => c.id)]
  const reordered = expected.join() !== d.columns.map((c) => c.id).join()
  if (reordered) changes.push('New column order')
  const system = ct.fieldLinks.filter((l) => isSystemLink(l.name)).map((l) => l.name)
  return {
    changes,
    properties,
    removed: removed.map((l) => l.id),
    added: added.map((c) => c.id),
    flags,
    order: reordered ? [...system, ...d.columns.map((c) => c.internalName)] : undefined,
  }
}

/** The content type after saving, as a PnP template <pnp:ContentType>. */
export function contentTypeEditPreviewXml(ct: IContentTypeInfo, d: IContentTypeDraft): string {
  return contentTypeXml({
    ...ct,
    name: d.name.trim(),
    description: d.description,
    group: d.group.trim(),
    fieldLinks: [
      ...ct.fieldLinks.filter((l) => isSystemLink(l.name)),
      ...d.columns.map((c) => ({ id: c.id, name: c.internalName, required: c.required, hidden: c.hidden })),
    ],
  })
}

/**
 * Saves the edit in steps: properties, removed columns, added columns, Required/Hidden, order.
 * With push, lists and child content types get the changes too. If a step fails, the error says
 * which steps were already saved.
 */
export async function updateContentType(run: RunRequests, schema: ISiteSchema, ct: IContentTypeInfo, edit: IContentTypeEdit, push: boolean) {
  const { siteId, webId } = schema
  const steps: { label: string; body: string }[] = []
  if (edit.properties) steps.push({ label: 'the name, description and group', body: csom.setContentTypeProperties(siteId, webId, ct.id, edit.properties, push) })
  if (edit.removed.length) steps.push({ label: 'removing columns', body: csom.removeFieldLinks(siteId, webId, ct.id, edit.removed, push) })
  if (edit.added.length) steps.push({ label: 'adding columns', body: csom.addFieldLinks(siteId, webId, ct.id, edit.added, push) })
  if (edit.flags.length) steps.push({ label: 'required and hidden columns', body: csom.setFieldLinkProperties(siteId, webId, ct.id, edit.flags, push) })
  if (edit.order) steps.push({ label: 'the column order', body: csom.reorderFieldLinks(siteId, webId, ct.id, edit.order) })
  const done: string[] = []
  for (const step of steps) {
    try {
      await must(run, [{ method: 'POST', url: '_vti_bin/client.svc/ProcessQuery', csom: true, body: step.body, label: `Save ${step.label}` }])
    } catch (e: any) {
      const message = e?.message || String(e)
      throw new Error(done.length ? `Saved ${done.join(', ')}, but ${step.label} failed: ${message}` : message)
    }
    done.push(step.label)
  }
}
