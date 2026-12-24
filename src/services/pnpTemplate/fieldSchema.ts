/** Small helpers for reading field SchemaXml and SharePoint IDs. */

/** GUID in lower-case "D" format (no braces), or '' if the value isn't a GUID. */
export function normalizeGuid(value: string | null | undefined): string {
  const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(value ?? '')
  return m ? m[0].toLowerCase() : ''
}

export function parseXml(xml: string): Element {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const error = doc.getElementsByTagName('parsererror')[0]
  if (error) throw new Error(`Invalid XML: ${error.textContent?.trim().slice(0, 200)}`)
  return doc.documentElement
}

export function serializeXml(element: Element): string {
  return new XMLSerializer().serializeToString(element)
}

export const isTaxonomyType = (type: string) => type === 'TaxonomyFieldType' || type === 'TaxonomyFieldTypeMulti'

/** Value of <Customization><ArrayOfProperty><Property><Name>name</Name><Value>…</Value> in a taxonomy field. */
export function getCustomizationProperty(field: Element, name: string): Element | undefined {
  const properties = Array.from(field.getElementsByTagName('Property'))
  const property = properties.find((p) => p.getElementsByTagName('Name')[0]?.textContent === name)
  return property?.getElementsByTagName('Value')[0]
}

/** Internal names referenced by a calculated field's <FieldRefs>. */
export function getFieldRefNames(field: Element): string[] {
  const refs = field.getElementsByTagName('FieldRefs')[0]
  if (!refs) return []
  return Array.from(refs.getElementsByTagName('FieldRef'))
    .map((r) => r.getAttribute('Name') ?? '')
    .filter(Boolean)
}

/** Child element by tag name, direct children only. */
export function childElement(parent: Element, tagName: string): Element | undefined {
  return Array.from(parent.children).find((c) => c.tagName === tagName)
}

const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/**
 * Indents XML for reading. Elements whose children are only elements are split over lines;
 * an element with any text keeps its content exactly as it was. Returns the input if it isn't XML.
 */
export function prettyXml(xml: string, indentUnit = '  '): string {
  let root: Element
  try {
    root = parseXml(xml)
  } catch {
    return xml
  }
  const serializer = new XMLSerializer()
  const lines: string[] = []
  const write = (el: Element, indent: string) => {
    const attrs = Array.from(el.attributes)
      .map((a) => ` ${a.name}="${escapeAttr(a.value)}"`)
      .join('')
    const nodes = Array.from(el.childNodes).filter((n) => !(n.nodeType === Node.TEXT_NODE && !n.nodeValue?.trim()))
    if (nodes.length === 0) {
      lines.push(`${indent}<${el.tagName}${attrs} />`)
    } else if (nodes.every((n) => n.nodeType === Node.ELEMENT_NODE)) {
      lines.push(`${indent}<${el.tagName}${attrs}>`)
      nodes.forEach((n) => write(n as Element, indent + indentUnit))
      lines.push(`${indent}</${el.tagName}>`)
    } else {
      // Text, CDATA or mixed content: keep it untouched.
      lines.push(indent + serializer.serializeToString(el))
    }
  }
  write(root, '')
  return lines.join('\n')
}
