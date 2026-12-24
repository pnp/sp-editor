import { isBuiltInContentType, isBuiltInField } from '../builtInIds'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from '../model'

export const WEB_ID = '11111111-2222-3333-4444-555555555555'
export const LIST_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
export const TERM_SET_ID = '99999999-8888-7777-6666-555555555555'

export function column(id: string, internalName: string, type: string, schemaXml: string, title = internalName): ISiteColumn {
  return { id, internalName, title, group: 'Test', type, hidden: false, builtIn: isBuiltInField(id), schemaXml }
}

export function contentType(id: string, name: string, links: { id: string; name: string; required?: boolean }[] = []): IContentTypeInfo {
  return {
    id,
    name,
    description: '',
    group: 'Test',
    hidden: false,
    sealed: false,
    readOnly: false,
    newFormUrl: '',
    editFormUrl: '',
    displayFormUrl: '',
    documentTemplate: '',
    fieldLinks: links.map((l) => ({ id: l.id, name: l.name, required: !!l.required, hidden: false })),
    builtIn: isBuiltInContentType(id),
    fromHub: false,
    schemaXml: '',
  }
}

export const cost = column(
  'c0000000-0000-0000-0000-000000000001',
  'Cost',
  'Currency',
  '<Field Type="Currency" ID="{c0000000-0000-0000-0000-000000000001}" Name="Cost" StaticName="Cost" DisplayName="Cost" Version="3" />'
)
export const costCenter = column(
  'c0000000-0000-0000-0000-000000000002',
  'CostCenter',
  'Text',
  '<Field Type="Text" ID="{c0000000-0000-0000-0000-000000000002}" Name="CostCenter" StaticName="CostCenter" DisplayName="Cost Center" />',
  'Cost Center'
)
export const total = column(
  'c0000000-0000-0000-0000-000000000003',
  'Total',
  'Calculated',
  '<Field Type="Calculated" ID="{c0000000-0000-0000-0000-000000000003}" Name="Total" StaticName="Total" DisplayName="Total" ResultType="Text">' +
    '<Formula>=Cost*2&amp;CostCenter</Formula><FieldRefs><FieldRef Name="Cost" /><FieldRef Name="CostCenter" /></FieldRefs></Field>'
)
export const project = column(
  'c0000000-0000-0000-0000-000000000004',
  'ProjectLookup',
  'Lookup',
  `<Field Type="Lookup" ID="{c0000000-0000-0000-0000-000000000004}" Name="ProjectLookup" StaticName="ProjectLookup" DisplayName="Project" List="{${LIST_ID}}" WebId="${WEB_ID}" ShowField="Title" SourceID="{${WEB_ID}}" />`,
  'Project'
)
export const noteField = column(
  'c0000000-0000-0000-0000-000000000006',
  'Region_0',
  'Note',
  '<Field Type="Note" ID="{c0000000-0000-0000-0000-000000000006}" Name="Region_0" StaticName="Region_0" DisplayName="Region_0" Hidden="TRUE" />'
)
export const region = column(
  'c0000000-0000-0000-0000-000000000005',
  'Region',
  'TaxonomyFieldType',
  '<Field Type="TaxonomyFieldType" ID="{c0000000-0000-0000-0000-000000000005}" Name="Region" StaticName="Region" DisplayName="Region" ShowField="Term1033">' +
    '<Customization><ArrayOfProperty>' +
    '<Property><Name>SspId</Name><Value xmlns:q1="http://www.w3.org/2001/XMLSchema" p4:type="q1:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">6b66adb0-a79c-4f80-a4ea-35d31543bffd</Value></Property>' +
    `<Property><Name>TermSetId</Name><Value xmlns:q2="http://www.w3.org/2001/XMLSchema" p4:type="q2:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">${TERM_SET_ID}</Value></Property>` +
    '<Property><Name>TextField</Name><Value xmlns:q6="http://www.w3.org/2001/XMLSchema" p4:type="q6:string" xmlns:p4="http://www.w3.org/2001/XMLSchema-instance">{c0000000-0000-0000-0000-000000000006}</Value></Property>' +
    '</ArrayOfProperty></Customization></Field>'
)
/** A built-in column: Title. */
export const title = column(
  'fa564e0f-0c70-4ab9-b863-0177e6ddd247',
  'Title',
  'Text',
  '<Field Type="Text" ID="{fa564e0f-0c70-4ab9-b863-0177e6ddd247}" Name="Title" StaticName="Title" DisplayName="Title" />'
)

export const PROJECT_CT = '0x0100A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1A1'
export const CHILD_CT = PROJECT_CT + '00B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2B2'

export function schema(): ISiteSchema {
  return {
    siteId: '00000000-0000-0000-0000-00000000000a',
    webId: WEB_ID,
    webUrl: 'https://contoso.sharepoint.com/sites/source',
    webTitle: 'Source',
    siteUrl: '',
    fields: [title, cost, costCenter, total, project, noteField, region],
    contentTypes: [
      contentType('0x01', 'Item', [{ id: title.id, name: 'Title' }]),
      contentType(PROJECT_CT, 'Project', [
        { id: title.id, name: 'Title' },
        { id: total.id, name: 'Total', required: true },
        { id: region.id, name: 'Region' },
      ]),
      contentType(CHILD_CT, 'Project Child', [{ id: project.id, name: 'ProjectLookup' }]),
    ],
    lists: [{ id: LIST_ID, title: 'Projects & Programs', url: '/sites/source/Lists/Projects' }],
  }
}
