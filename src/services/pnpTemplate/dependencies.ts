/**
 * Turns the user's selection into a complete, importable set: everything a selected
 * item needs is added, with the reason, and anything that can't be included is a warning.
 *
 * - content type → its custom parent content types and its custom columns
 * - managed metadata column → its hidden note column (TextField)
 * - calculated column → the custom columns its formula uses
 * - dependent lookup → its primary lookup column
 * - lookup column → a warning naming the list it needs on the target site
 *
 * Built-in items are exported when picked, but never added as a dependency: the target site has them.
 */
import { isBuiltInContentType } from './builtInIds'
import { getCustomizationProperty, getFieldRefNames, isTaxonomyType, normalizeGuid, parseXml } from './fieldSchema'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from './model'

export interface IAddedItem {
  kind: 'column' | 'contentType'
  id: string
  name: string
  reason: string
}

export interface IResolvedSelection {
  /** In site order. */
  fields: ISiteColumn[]
  /** Sorted by ID, so parents come before their children. */
  contentTypes: IContentTypeInfo[]
  added: IAddedItem[]
  warnings: string[]
}

export function resolveSelection(schema: ISiteSchema, fieldIds: Iterable<string>, contentTypeIds: Iterable<string>): IResolvedSelection {
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]))
  const fieldsByName = new Map(schema.fields.map((f) => [f.internalName, f]))
  const ctsById = new Map(schema.contentTypes.map((c) => [c.id.toUpperCase(), c]))
  const listsById = new Map(schema.lists.map((l) => [l.id, l]))

  const fields = new Set<string>()
  const cts = new Set<string>()
  const added: IAddedItem[] = []
  const warnings: string[] = []
  const warn = (message: string) => {
    if (!warnings.includes(message)) warnings.push(message)
  }

  const addField = (id: string, reason?: string) => {
    const field = fieldsById.get(normalizeGuid(id))
    // Built-in columns are exported only when picked; never added as a dependency.
    if (!field || fields.has(field.id) || (field.builtIn && reason)) return
    fields.add(field.id)
    if (reason) added.push({ kind: 'column', id: field.id, name: field.title, reason })

    let element: Element
    try {
      element = parseXml(field.schemaXml)
    } catch {
      warn(`Column "${field.title}" has schema XML that can't be read; it's exported as is.`)
      return
    }

    if (isTaxonomyType(field.type)) {
      const textField = normalizeGuid(getCustomizationProperty(element, 'TextField')?.textContent)
      if (textField) addField(textField, `note column of "${field.title}"`)
    }

    if (field.type === 'Calculated') {
      for (const name of getFieldRefNames(element)) {
        const used = fieldsByName.get(name)
        if (used && !used.builtIn) addField(used.id, `used in the formula of "${field.title}"`)
      }
    }

    const primary = element.getAttribute('FieldRef')
    if (primary && (field.type === 'Lookup' || field.type === 'LookupMulti')) {
      addField(primary, `primary column of dependent lookup "${field.title}"`)
    }

    const listAttribute = element.getAttribute('List') ?? ''
    const listId = normalizeGuid(listAttribute)
    if ((field.type === 'Lookup' || field.type === 'LookupMulti') && listId && !primary) {
      const list = listsById.get(listId)
      if (list) {
        warn(`Lookup "${field.title}" uses the list "${list.title}". A list with that title must exist on the target site before importing.`)
      } else {
        warn(`Lookup "${field.title}" uses a list that isn't in this site (${listId}); it will keep that list ID.`)
      }
    }
  }

  const addContentType = (id: string, reason?: string) => {
    const ct = ctsById.get(id.toUpperCase())
    if (!ct || cts.has(ct.id.toUpperCase()) || (ct.builtIn && reason)) return
    cts.add(ct.id.toUpperCase())
    if (reason) added.push({ kind: 'contentType', id: ct.id, name: ct.name, reason })

    // Custom ancestors in this web. An ID is its parent's ID plus "00"+GUID or two hex digits.
    for (const other of schema.contentTypes) {
      const otherId = other.id.toUpperCase()
      if (otherId !== ct.id.toUpperCase() && ct.id.toUpperCase().startsWith(otherId) && !other.builtIn) {
        addContentType(other.id, `parent of "${ct.name}"`)
      }
    }
    if (!hasParentInWeb(ct, schema.contentTypes)) {
      warn(`The parent of content type "${ct.name}" isn't in this site; it must exist on the target site.`)
    }

    for (const link of ct.fieldLinks) {
      const field = fieldsById.get(link.id)
      if (field) addField(field.id, `column of "${ct.name}"`)
      else warn(`Content type "${ct.name}" uses column "${link.name}", which isn't a site column of this site.`)
    }
  }

  Array.from(contentTypeIds).forEach((id) => addContentType(id))
  Array.from(fieldIds).forEach((id) => addField(id))

  return {
    fields: schema.fields.filter((f) => fields.has(f.id)),
    contentTypes: schema.contentTypes
      .filter((c) => cts.has(c.id.toUpperCase()))
      .sort((a, b) => a.id.toUpperCase().localeCompare(b.id.toUpperCase())),
    added,
    warnings,
  }
}

/** Parent ID = the ID without its last segment ("00"+32 hex digits, or 2 hex digits). */
export function parentContentTypeId(id: string): string {
  if (id.length <= 4) return ''
  return /00[0-9A-F]{32}$/i.test(id) && id.length > 36 ? id.slice(0, -34) : id.slice(0, -2)
}

function hasParentInWeb(ct: IContentTypeInfo, all: IContentTypeInfo[]): boolean {
  // Built-in parents (Item, Document, …) exist on every site, also when this is a subsite.
  const parent = parentContentTypeId(ct.id).toUpperCase()
  return !parent || isBuiltInContentType(parent) || all.some((c) => c.id.toUpperCase() === parent)
}
