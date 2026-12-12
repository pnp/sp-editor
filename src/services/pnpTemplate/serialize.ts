/**
 * Writes a PnP provisioning template, schema 2022-09: the newest version PnP PowerShell's
 * default engine (PnP Framework) reads; PnP Core's engine reads it as well.
 */
import { xmlEscape } from './csom'
import type { IContentTypeInfo } from './model'

export const PNP_SCHEMA_2022_09 = 'http://schemas.dev.office.com/PnP/2022/09/ProvisioningSchema'

export interface ITemplateContent {
  /** Site column SchemaXml, already tokenized, in template order. */
  fieldSchemas: string[]
  /** Sorted so parents come before children. */
  contentTypes: IContentTypeInfo[]
  /** e.g. "SP Editor 8.2.2" */
  generator: string
  displayName?: string
}

const newXmlId = () => crypto.randomUUID().replace(/-/g, '').toUpperCase()

const attr = (name: string, value: string | boolean | undefined) => {
  if (value === undefined || value === '' || value === false) return ''
  return ` ${name}="${value === true ? 'true' : xmlEscape(value)}"`
}

/** One <pnp:ContentType> element, as it goes inside <pnp:ContentTypes>. */
export function contentTypeXml(ct: IContentTypeInfo, indent = ''): string {
  const head =
    `${indent}<pnp:ContentType` +
    attr('ID', ct.id) +
    attr('Name', ct.name) +
    attr('Description', ct.description) +
    attr('Group', ct.group) +
    attr('Hidden', ct.hidden) +
    attr('Sealed', ct.sealed) +
    attr('ReadOnly', ct.readOnly) +
    attr('NewFormUrl', ct.newFormUrl) +
    attr('EditFormUrl', ct.editFormUrl) +
    attr('DisplayFormUrl', ct.displayFormUrl)

  const children: string[] = []
  if (ct.fieldLinks.length > 0) {
    children.push(`${indent}  <pnp:FieldRefs>`)
    for (const link of ct.fieldLinks) {
      children.push(
        `${indent}    <pnp:FieldRef` + attr('ID', link.id) + attr('Name', link.name) + attr('Required', link.required) + attr('Hidden', link.hidden) + ' />'
      )
    }
    children.push(`${indent}  </pnp:FieldRefs>`)
  }
  // Like PnP: templates stored in the content type's _cts folder need the file itself, which we don't export.
  if (ct.documentTemplate && !ct.documentTemplate.startsWith('_cts/')) {
    children.push(`${indent}  <pnp:DocumentTemplate${attr('TargetName', ct.documentTemplate)} />`)
  }

  return children.length === 0 ? `${head} />` : `${head}>\n${children.join('\n')}\n${indent}</pnp:ContentType>`
}

export function buildTemplateXml(content: ITemplateContent): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<pnp:Provisioning xmlns:pnp="${PNP_SCHEMA_2022_09}">`,
    `  <pnp:Preferences${attr('Generator', content.generator)} />`,
    `  <pnp:Templates ID="CONTAINER-TEMPLATE-${newXmlId()}">`,
    `    <pnp:ProvisioningTemplate ID="TEMPLATE-${newXmlId()}" Version="1"${attr('DisplayName', content.displayName)}>`,
  ]
  if (content.fieldSchemas.length > 0) {
    lines.push('      <pnp:SiteFields>')
    for (const schema of content.fieldSchemas) lines.push(`        ${schema}`)
    lines.push('      </pnp:SiteFields>')
  }
  if (content.contentTypes.length > 0) {
    lines.push('      <pnp:ContentTypes>')
    for (const ct of content.contentTypes) lines.push(contentTypeXml(ct, '        '))
    lines.push('      </pnp:ContentTypes>')
  }
  lines.push('    </pnp:ProvisioningTemplate>', '  </pnp:Templates>', '</pnp:Provisioning>', '')
  return lines.join('\n')
}
