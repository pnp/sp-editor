/**
 * Builders for CSOM ProcessQuery request XML, for the operations SharePoint REST can't do.
 * The shapes follow the requests PnP Core SDK sends (PnP.Core/Services/Core/CSOM/Requests).
 *
 * Object identities use the same "740c6a0b-…:site:{siteId}:web:{webId}" form the
 * property bag pages already send.
 */

const SP_NAMESPACE = 'http://schemas.microsoft.com/sharepoint/clientquery/2009'
const CLIENT_CONTEXT_TYPE_ID = '{3747adcd-a3c3-41b9-bfab-4a64dd2f1e0a}'
const CONTENT_TYPE_CREATION_TYPE_ID = '{168f3091-4554-4f14-8866-b20d48e45b54}'
const FIELD_LINK_CREATION_TYPE_ID = '{63fb2c92-8f65-4bbb-a658-b6cd294403f4}'
const LIST_CREATION_TYPE_ID = '{e247b7fc-095e-4ea4-a4c9-c5d373723d8c}'
const IDENTITY_PREFIX = '740c6a0b-85e2-48a0-a494-e0f1759d4aa7'

export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const webIdentity = (siteId: string, webId: string) => `${IDENTITY_PREFIX}:site:${siteId}:web:${webId}`
const contentTypeIdentity = (siteId: string, webId: string, ctId: string) =>
  `${webIdentity(siteId, webId)}:contenttype:${ctId}`
const fieldIdentity = (siteId: string, webId: string, fieldId: string) =>
  `${webIdentity(siteId, webId)}:field:${fieldId}`

const request = (actions: string, objectPaths: string) =>
  `<Request xmlns="${SP_NAMESPACE}" SchemaVersion="15.0.0.0" LibraryVersion="16.0.0.0" ApplicationName="SPEditor">` +
  `<Actions>${actions}</Actions><ObjectPaths>${objectPaths}</ObjectPaths></Request>`

const stringProperty = (name: string, value: string | undefined | null) =>
  value === undefined || value === null
    ? `<Property Name="${name}" Type="Null" />`
    : `<Property Name="${name}" Type="String">${xmlEscape(value)}</Property>`

/** Web.ContentTypes.Add with a fixed ID. The parent is taken from the ID prefix. */
export function createContentType(ct: { id: string; name: string; description?: string; group?: string }): string {
  return request(
    `<ObjectPath Id="5" ObjectPathId="4" />` +
      `<Query Id="6" ObjectPathId="4"><Query SelectAllProperties="false"><Properties>` +
      `<Property Name="StringId" ScalarProperty="true" /></Properties></Query></Query>`,
    `<StaticProperty Id="1" TypeId="${CLIENT_CONTEXT_TYPE_ID}" Name="Current" />` +
      `<Property Id="2" ParentId="1" Name="Web" />` +
      `<Property Id="3" ParentId="2" Name="ContentTypes" />` +
      `<Method Id="4" ParentId="3" Name="Add"><Parameters>` +
      `<Parameter TypeId="${CONTENT_TYPE_CREATION_TYPE_ID}">` +
      stringProperty('Description', ct.description ?? '') +
      stringProperty('Group', ct.group ?? '') +
      stringProperty('Id', ct.id) +
      stringProperty('Name', ct.name) +
      stringProperty('ParentContentType', null) +
      `</Parameter></Parameters></Method>`
  )
}

/** Adds site columns to a site content type (one FieldLinks.Add each), then ct.Update(updateChildren). */
export function addFieldLinks(siteId: string, webId: string, ctId: string, fieldIds: string[], updateChildren = true): string {
  let actions = ''
  let paths =
    `<Identity Id="1" Name="${contentTypeIdentity(siteId, webId, ctId)}" />` +
    `<Property Id="2" ParentId="1" Name="FieldLinks" />`
  let id = 10
  for (const fieldId of fieldIds) {
    const fieldPathId = id++
    const addPathId = id++
    paths +=
      `<Identity Id="${fieldPathId}" Name="${fieldIdentity(siteId, webId, fieldId)}" />` +
      `<Method Id="${addPathId}" ParentId="2" Name="Add"><Parameters>` +
      `<Parameter TypeId="${FIELD_LINK_CREATION_TYPE_ID}"><Property Name="Field" ObjectPathId="${fieldPathId}" /></Parameter>` +
      `</Parameters></Method>`
    actions += `<ObjectPath Id="${id++}" ObjectPathId="${addPathId}" />`
  }
  actions += `<Method Name="Update" Id="${id++}" ObjectPathId="1"><Parameters><Parameter Type="Boolean">${updateChildren}</Parameter></Parameters></Method>`
  return request(actions, paths)
}

/** FieldLinks.Reorder(internalNames), then ct.Update(false) as PnP does. */
export function reorderFieldLinks(siteId: string, webId: string, ctId: string, internalNames: string[]): string {
  const names = internalNames.map((n) => `<Object Type="String">${xmlEscape(n)}</Object>`).join('')
  return request(
    `<Method Name="Reorder" Id="10" ObjectPathId="2"><Parameters><Parameter Type="Array">${names}</Parameter></Parameters></Method>` +
      `<Method Name="Update" Id="11" ObjectPathId="1"><Parameters><Parameter Type="Boolean">false</Parameter></Parameters></Method>`,
    `<Identity Id="1" Name="${contentTypeIdentity(siteId, webId, ctId)}" />` +
      `<Property Id="2" ParentId="1" Name="FieldLinks" />`
  )
}

/** Sets a site column's SchemaXml; with push, the change also goes to the lists using it. */
export function updateFieldSchemaAndPush(siteId: string, webId: string, fieldId: string, schemaXml: string, push = true): string {
  return request(
    `<SetProperty Id="10" ObjectPathId="1" Name="SchemaXml"><Parameter Type="String">${xmlEscape(schemaXml)}</Parameter></SetProperty>` +
      `<Method Name="UpdateAndPushChanges" Id="11" ObjectPathId="1"><Parameters><Parameter Type="Boolean">${push}</Parameter></Parameters></Method>`,
    `<Identity Id="1" Name="${fieldIdentity(siteId, webId, fieldId)}" />`
  )
}

/** Web.Lists.Add with a fixed URL (REST can't set the URL). Returns the new list's Id. */
export function createList(list: {
  title: string
  url: string
  templateType: number
  description?: string
  onQuickLaunch?: boolean
}): string {
  return request(
    `<ObjectPath Id="5" ObjectPathId="4" />` +
      `<Query Id="6" ObjectPathId="4"><Query SelectAllProperties="false"><Properties>` +
      `<Property Name="Id" ScalarProperty="true" /></Properties></Query></Query>`,
    `<StaticProperty Id="1" TypeId="${CLIENT_CONTEXT_TYPE_ID}" Name="Current" />` +
      `<Property Id="2" ParentId="1" Name="Web" />` +
      `<Property Id="3" ParentId="2" Name="Lists" />` +
      `<Method Id="4" ParentId="3" Name="Add"><Parameters>` +
      `<Parameter TypeId="${LIST_CREATION_TYPE_ID}">` +
      stringProperty('Title', list.title) +
      stringProperty('Description', list.description ?? '') +
      `<Property Name="TemplateType" Type="Int32">${list.templateType}</Property>` +
      `<Property Name="QuickLaunchOption" Type="Enum">${list.onQuickLaunch ? 1 : 0}</Property>` +
      stringProperty('Url', list.url) +
      `</Parameter></Parameters></Method>`
  )
}

/** Sets Required/Hidden on a content type's field links (FieldLinks.GetById), then ct.Update(updateChildren). */
export function setFieldLinkProperties(
  siteId: string,
  webId: string,
  ctId: string,
  links: { id: string; required: boolean; hidden: boolean }[],
  updateChildren = false
): string {
  let actions = ''
  let paths =
    `<Identity Id="1" Name="${contentTypeIdentity(siteId, webId, ctId)}" />` +
    `<Property Id="2" ParentId="1" Name="FieldLinks" />`
  let id = 10
  for (const link of links) {
    const linkPathId = id++
    paths +=
      `<Method Id="${linkPathId}" ParentId="2" Name="GetById"><Parameters>` +
      `<Parameter Type="Guid">{${link.id}}</Parameter></Parameters></Method>`
    actions +=
      `<SetProperty Id="${id++}" ObjectPathId="${linkPathId}" Name="Required"><Parameter Type="Boolean">${link.required}</Parameter></SetProperty>` +
      `<SetProperty Id="${id++}" ObjectPathId="${linkPathId}" Name="Hidden"><Parameter Type="Boolean">${link.hidden}</Parameter></SetProperty>`
  }
  actions += `<Method Name="Update" Id="${id++}" ObjectPathId="1"><Parameters><Parameter Type="Boolean">${updateChildren}</Parameter></Parameters></Method>`
  return request(actions, paths)
}

/** Adds an existing site column to a list (list.Fields.Add(field)). */
export function addFieldToList(siteId: string, webId: string, listId: string, fieldId: string): string {
  return request(
    `<ObjectPath Id="5" ObjectPathId="4" />`,
    `<Identity Id="1" Name="${fieldIdentity(siteId, webId, fieldId)}" />` +
      `<Identity Id="2" Name="${webIdentity(siteId, webId)}:list:${listId}" />` +
      `<Property Id="3" ParentId="2" Name="Fields" />` +
      `<Method Id="4" ParentId="3" Name="Add"><Parameters><Parameter ObjectPathId="1" /></Parameters></Method>`
  )
}

/** Sets a content type's Name, Description and Group, then ct.Update(updateChildren). */
export function setContentTypeProperties(
  siteId: string,
  webId: string,
  ctId: string,
  props: { name: string; description: string; group: string },
  updateChildren = false
): string {
  const set = (id: number, name: string, value: string) =>
    `<SetProperty Id="${id}" ObjectPathId="1" Name="${name}"><Parameter Type="String">${xmlEscape(value)}</Parameter></SetProperty>`
  return request(
    set(10, 'Name', props.name) +
      set(11, 'Description', props.description) +
      set(12, 'Group', props.group) +
      `<Method Name="Update" Id="13" ObjectPathId="1"><Parameters><Parameter Type="Boolean">${updateChildren}</Parameter></Parameters></Method>`,
    `<Identity Id="1" Name="${contentTypeIdentity(siteId, webId, ctId)}" />`
  )
}

/** Removes columns from a content type (FieldLinks.GetById(id).DeleteObject()), then ct.Update(updateChildren). */
export function removeFieldLinks(siteId: string, webId: string, ctId: string, fieldIds: string[], updateChildren = false): string {
  let actions = ''
  let paths = `<Identity Id="1" Name="${contentTypeIdentity(siteId, webId, ctId)}" /><Property Id="2" ParentId="1" Name="FieldLinks" />`
  let id = 10
  for (const fieldId of fieldIds) {
    const linkPathId = id++
    paths += `<Method Id="${linkPathId}" ParentId="2" Name="GetById"><Parameters><Parameter Type="Guid">{${fieldId}}</Parameter></Parameters></Method>`
    actions += `<Method Name="DeleteObject" Id="${id++}" ObjectPathId="${linkPathId}" />`
  }
  actions += `<Method Name="Update" Id="${id++}" ObjectPathId="1"><Parameters><Parameter Type="Boolean">${updateChildren}</Parameter></Parameters></Method>`
  return request(actions, paths)
}
