import { isSharePointSource, markFeatureContentTypes } from '../extract'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from '../model'

const field = (id: string, sourceId: string, builtIn = false): ISiteColumn => ({
  id,
  internalName: id,
  title: id,
  group: '',
  type: 'Text',
  hidden: false,
  builtIn,
  schemaXml: `<Field ID="{${id}}" SourceID="${sourceId}" />`,
})

const ct = (id: string, links: string[], featureId: boolean, builtIn = false): IContentTypeInfo => ({
  id,
  name: id,
  description: '',
  group: '',
  hidden: false,
  sealed: false,
  readOnly: false,
  newFormUrl: '',
  editFormUrl: '',
  displayFormUrl: '',
  documentTemplate: '',
  fieldLinks: links.map((l) => ({ id: l, name: l, required: false, hidden: false })),
  builtIn,
  fromHub: false,
  schemaXml: `<ContentType ID="${id}" Name="${id}"${featureId ? ' FeatureId="{a1b2}"' : ''}><FieldRefs /></ContentType>`,
})

describe('built-in detection', () => {
  it('treats fields from SharePoint features as built-in', () => {
    expect(isSharePointSource('<Field SourceID="http://schemas.microsoft.com/sharepoint/v3" />')).toBe(true)
    expect(isSharePointSource('<Field SourceID="http://schemas.microsoft.com/sharepoint/v3/fields" />')).toBe(true)
    expect(isSharePointSource('<Field SourceID="{0f9e1c4a-1111-2222-3333-444455556666}" />')).toBe(false)
    expect(isSharePointSource('<Field Name="A" />')).toBe(false)
  })

  it('marks feature content types built-in only when their own columns are built-in', () => {
    const schema: ISiteSchema = {
      siteId: '',
      webId: '',
      webUrl: '',
      webTitle: '',
      siteUrl: '',
      lists: [],
      fields: [field('fa564e0f-0c70-4ab9-b863-0177e6ddd247', 'http://schemas.microsoft.com/sharepoint/v3', true), field('sp', 'http://schemas.microsoft.com/sharepoint/v3', true), field('custom', '{web}'),
        field('sp2', 'http://schemas.microsoft.com/sharepoint/v3', true),
        field('52578fc3-1f01-4f4d-b016-94ccbcf428cf', 'http://schemas.microsoft.com/sharepoint/v3', true)],
      contentTypes: [
        ct('0x0101', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247'], true, true),
        ct('0x0101009D1C', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247', 'sp'], true), // e.g. Html Page
        ct('0x0101009D1C01', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247', 'sp', 'custom'], true), // custom solution with a FeatureId
        ct('0x010100AA', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247'], false), // created in the UI
        ct('0x0101009D1C00EE', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247', 'sp'], false), // Html Page: no FeatureId, no columns of its own, uses newer SharePoint columns
        { ...ct('0x010100C5033D', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247'], false), sealed: true, group: '_Hidden' }, // Design File
        ct('0x010100BB', ['fa564e0f-0c70-4ab9-b863-0177e6ddd247', '52578fc3-1f01-4f4d-b016-94ccbcf428cf'], false), // made in the UI, adds only an old built-in column
      ],
    }
    markFeatureContentTypes(schema)
    expect(schema.contentTypes.map((c) => c.builtIn)).toEqual([true, true, false, false, true, true, false])
  })
})
