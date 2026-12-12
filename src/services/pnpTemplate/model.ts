/** What we read from a site: site columns, content types and lists (for lookups). */

export interface ISiteColumn {
  /** GUID, lower-case, without braces. */
  id: string
  internalName: string
  title: string
  group: string
  type: string
  hidden: boolean
  builtIn: boolean
  schemaXml: string
}

export interface IFieldLink {
  id: string
  name: string
  required: boolean
  hidden: boolean
}

export interface IContentTypeInfo {
  /** e.g. 0x0100ABC…; the parent is implicit in the ID prefix. */
  id: string
  name: string
  description: string
  group: string
  hidden: boolean
  sealed: boolean
  readOnly: boolean
  newFormUrl: string
  editFormUrl: string
  displayFormUrl: string
  documentTemplate: string
  fieldLinks: IFieldLink[]
  builtIn: boolean
  /** Published from the content type hub (syndicated); PnP skips these by default. */
  fromHub: boolean
  /** As SharePoint returns it, for display. */
  schemaXml: string
}

export interface IListInfo {
  id: string
  title: string
  url: string
  /** System lists such as TaxonomyHiddenList. */
  hidden?: boolean
}

export interface ISiteSchema {
  siteId: string
  /** Site collection URL; differs from webUrl on a subsite. */
  siteUrl: string
  webId: string
  webUrl: string
  webTitle: string
  fields: ISiteColumn[]
  contentTypes: IContentTypeInfo[]
  lists: IListInfo[]
}
