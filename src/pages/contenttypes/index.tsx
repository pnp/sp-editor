import { IonContent, IonPage } from '@ionic/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CommandBar,
  DefaultButton,
  Link,
  ICommandBarItemProps,
  IColumn,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  Pivot,
  PivotItem,
  ScrollablePane,
  SearchBox,
  Spinner,
  Stack,
  Text,
} from '@fluentui/react'
import Header from '../../components/header'
import { executeRequests, ISpRequest, ISpResponse } from './chrome/executeRequests'
import { readSiteSchema } from '../../services/pnpTemplate/extract'
import { resolveSelection } from '../../services/pnpTemplate/dependencies'
import type { IContentTypeInfo, ISiteColumn, ISiteSchema } from '../../services/pnpTemplate/model'
import SchemaTable from './components/SchemaTable'
import CodeView from './components/CodeView'
import { prettyXml } from '../../services/pnpTemplate/fieldSchema'
import ExportPanel from './components/ExportPanel'
import NewColumnPanel from './components/NewColumnPanel'
import ImportPanel from './components/ImportPanel'
import NewContentTypePanel from './components/NewContentTypePanel'
import { contentTypeDraftFrom, contentTypeEditDraft, draftFromSchema, IColumnDraft, IContentTypeDraft } from '../../services/pnpTemplate/create'

/**
 * Editing existing columns and content types is switched off for now: it can change lists that are
 * already in use, and it still needs testing on a real site. All the code is in place.
 *
 * To bring it back, set this to true. Double-clicking a row then opens the edit form instead of the XML view.
 * Test first, on a test site: save with and without "Also update the lists…" and check a list that uses the item.
 *
 * The editing code:
 *  - this page: the EDITING_ENABLED checks in onOpen, and editing / onSaved / onCopy on the two panels
 *  - NewColumnPanel and NewContentTypePanel: everything behind isEdit
 *  - services/pnpTemplate/create.ts: editColumnXml, updateColumn, contentTypeEdit, contentTypeEditDraft,
 *    contentTypeEditPreviewXml, updateContentType (tests in __tests__/create.test.ts)
 */
const EDITING_ENABLED: boolean = false

const run = async (requests: ISpRequest[], stopOnError = true): Promise<ISpResponse[]> => {
  const injection = await chrome.scripting.executeScript({
    target: { tabId: chrome.devtools.inspectedWindow.tabId },
    world: 'MAIN',
    args: [requests, stopOnError],
    func: executeRequests,
  })
  const res = injection[0]?.result as any
  if (!res) throw new Error('The page returned no result. Is a SharePoint page open in this tab?')
  if (res.errorMessage) throw new Error(res.errorMessage)
  return res.results
}

const fieldColumns: IColumn[] = [
  { key: 'title', name: 'Title', fieldName: 'title', minWidth: 150, maxWidth: 260, isResizable: true },
  { key: 'internalName', name: 'Internal name', fieldName: 'internalName', minWidth: 150, maxWidth: 260, isResizable: true },
  { key: 'type', name: 'Type', fieldName: 'type', minWidth: 100, maxWidth: 160, isResizable: true },
  { key: 'id', name: 'ID', fieldName: 'id', minWidth: 200, maxWidth: 300, isResizable: true },
  {
    key: 'flags',
    name: '',
    minWidth: 80,
    onRender: (f: ISiteColumn) => [f.builtIn && 'Built-in', f.hidden && 'Hidden'].filter(Boolean).join(', '),
  },
]

const ctColumns: IColumn[] = [
  { key: 'name', name: 'Name', fieldName: 'name', minWidth: 150, maxWidth: 260, isResizable: true },
  { key: 'id', name: 'ID', fieldName: 'id', minWidth: 200, maxWidth: 420, isResizable: true },
  { key: 'links', name: 'Columns', minWidth: 60, maxWidth: 70, onRender: (c: IContentTypeInfo) => c.fieldLinks.length },
  {
    key: 'flags',
    name: '',
    minWidth: 80,
    onRender: (c: IContentTypeInfo) =>
      [c.builtIn && 'Built-in', c.hidden && 'Hidden', c.fromHub && 'Content type hub', c.sealed && 'Sealed']
        .filter(Boolean)
        .join(', '),
  },
]

const fieldKey = (f: ISiteColumn) => f.id
const fieldGroup = (f: ISiteColumn) => f.group
const fieldSearch = (f: ISiteColumn) => `${f.title} ${f.internalName} ${f.type} ${f.id}`.toLowerCase()
const ctKey = (c: IContentTypeInfo) => c.id
const ctGroup = (c: IContentTypeInfo) => c.group
const ctSearch = (c: IContentTypeInfo) => `${c.name} ${c.id} ${c.description}`.toLowerCase()

const ContentTypesPage = () => {
  const [schema, setSchema] = useState<ISiteSchema | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('fields')
  const [filter, setFilter] = useState('')
  const [fieldIds, setFieldIds] = useState<Set<string>>(new Set())
  const [ctIds, setCtIds] = useState<Set<string>>(new Set())
  /** The XML view. With EDITING_ENABLED, only for columns the form can't edit. */
  const [details, setDetails] = useState<{ title: string; xml: string; copy?: () => void } | null>(null)
  /** Open "new" panels; initial is set for "Copy as new", editing only with EDITING_ENABLED. */
  const [newColumn, setNewColumn] = useState<{ initial: IColumnDraft | null; editing?: ISiteColumn } | null>(null)
  const [newCt, setNewCt] = useState<{ initial: IContentTypeDraft | null; editing?: IContentTypeInfo } | null>(null)
  const [notice, setNotice] = useState<{ text: string; tab: string; filter: string } | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSchema(await readSiteSchema(run))
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const fields = schema?.fields ?? []
  const contentTypes = schema?.contentTypes ?? []
  const selection = useMemo(
    () => (schema ? resolveSelection(schema, fieldIds, ctIds) : null),
    [schema, fieldIds, ctIds]
  )

  const selectedCount = fieldIds.size + ctIds.size
  const commands: ICommandBarItemProps[] = [
    {
      key: 'new',
      text: 'New',
      iconProps: { iconName: 'Add' },
      disabled: !schema,
      subMenuProps: {
        items: [
          { key: 'column', text: 'Column', iconProps: { iconName: 'InsertColumnsRight' }, onClick: () => setNewColumn({ initial: null }) },
          { key: 'ct', text: 'Content type', iconProps: { iconName: 'Documentation' }, onClick: () => setNewCt({ initial: null }) },
        ],
      },
    },
    { key: 'import', text: 'Import', iconProps: { iconName: 'Upload' }, disabled: !schema, onClick: () => setImportOpen(true) },
    {
      key: 'export',
      text: selectedCount ? `Export (${selectedCount})` : 'Export',
      iconProps: { iconName: 'Download' },
      disabled: !selectedCount,
      onClick: () => setExportOpen(true),
    },
    {
      key: 'clear',
      text: 'Clear selection',
      iconProps: { iconName: 'Clear' },
      disabled: !selectedCount,
      onClick: () => {
        setFieldIds(new Set())
        setCtIds(new Set())
      },
    },
    { key: 'refresh', text: 'Refresh', iconProps: { iconName: 'Refresh' }, disabled: loading, onClick: () => void load() },
  ]

  return (
    <IonPage>
      <Header title="Columns & Content Types" showOnLoad={false} headline="" content="" />
      <Stack tokens={{ childrenGap: 8 }} styles={{ root: { padding: '0 20px' } }}>
        <CommandBar items={commands} styles={{ root: { padding: 0 } }} />
        {error && <MessageBar messageBarType={MessageBarType.error}>{error}</MessageBar>}
        {notice && (
          <MessageBar messageBarType={MessageBarType.success} onDismiss={() => setNotice(null)}>
            {notice.text}{' '}
            <Link
              onClick={() => {
                setTab(notice.tab)
                setFilter(notice.filter)
                setNotice(null)
              }}
            >
              Show
            </Link>
          </MessageBar>
        )}
        {schema && (
          <>
            <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 16 }} wrap>
              <SearchBox
                placeholder="Filter by name, internal name, type, ID or group"
                value={filter}
                onChange={(_, v) => setFilter(v || '')}
                styles={{ root: { width: 360 } }}
              />
              <Text variant="small">
                {schema.webTitle} · {schema.webUrl} · double-click a row to see its schema XML
              </Text>
            </Stack>
            <Pivot headersOnly selectedKey={tab} onLinkClick={(item) => item && setTab(item.props.itemKey!)}>
              <PivotItem itemKey="fields" headerText="Site columns" itemCount={fields.length} />
              <PivotItem itemKey="contenttypes" headerText="Content types" itemCount={contentTypes.length} />
            </Pivot>
          </>
        )}
      </Stack>
      <IonContent>
        {loading && <Spinner label="Reading site columns and content types…" styles={{ root: { marginTop: 20 } }} />}
        {schema && !loading && (
          <ScrollablePane styles={{ contentContainer: { padding: '0 20px' } }}>
            {tab === 'fields' ? (
              <SchemaTable
                items={fields}
                columns={fieldColumns}
                getKey={fieldKey}
                getGroup={fieldGroup}
                getSearchText={fieldSearch}
                filter={filter}
                selected={fieldIds}
                onSelectionChange={setFieldIds}
                onOpen={(f) => {
                  // Editing: columns open in the form, with their XML; types it doesn't know show the XML only.
                  const edit = EDITING_ENABLED ? draftFromSchema(f.schemaXml, schema, 'edit') : null
                  if (edit) {
                    setNewColumn({ initial: edit, editing: f })
                    return
                  }
                  const copy = draftFromSchema(f.schemaXml, schema)
                  setDetails({
                    title: `${f.title} (${f.internalName})`,
                    xml: prettyXml(f.schemaXml),
                    copy: copy ? () => setNewColumn({ initial: copy }) : undefined,
                  })
                }}
              />
            ) : (
              <SchemaTable
                items={contentTypes}
                columns={ctColumns}
                getKey={ctKey}
                getGroup={ctGroup}
                getSearchText={ctSearch}
                filter={filter}
                selected={ctIds}
                onSelectionChange={setCtIds}
                onOpen={(c) => {
                  if (EDITING_ENABLED) {
                    setNewCt({ initial: contentTypeEditDraft(c, schema), editing: c })
                    return
                  }
                  setDetails({
                    title: c.name,
                    xml: prettyXml(c.schemaXml),
                    copy: c.sealed ? undefined : () => setNewCt({ initial: contentTypeDraftFrom(c, schema) }),
                  })
                }}
              />
            )}
          </ScrollablePane>
        )}

        <Panel
          isOpen={!!details}
          onDismiss={() => setDetails(null)}
          type={PanelType.large}
          headerText={details?.title}
          isLightDismiss
        >
          {details && (
            <Stack tokens={{ childrenGap: 8 }}>
              {details.copy && (
                <Stack horizontal>
                  <DefaultButton
                    iconProps={{ iconName: 'Copy' }}
                    text="Copy as new"
                    title="Open the New form prefilled from this one, with a new ID"
                    onClick={() => {
                      const copy = details.copy!
                      setDetails(null)
                      copy()
                    }}
                  />
                </Stack>
              )}
              <CodeView value={details.xml} height="calc(100vh - 190px)" />
            </Stack>
          )}
        </Panel>
        {schema && selection && (
          <ExportPanel
            isOpen={exportOpen}
            onDismiss={() => setExportOpen(false)}
            run={run}
            schema={schema}
            selection={selection}
          />
        )}
        {schema && (
          <NewColumnPanel
            isOpen={!!newColumn}
            initial={newColumn?.initial}
            editing={newColumn?.editing}
            onCopy={(editing) => setNewColumn({ initial: draftFromSchema(editing.schemaXml, schema) })}
            onDismiss={() => setNewColumn(null)}
            run={run}
            schema={schema}
            onCreated={(internalName, displayName, id) => {
              setNewColumn(null)
              setNotice({ text: `Created column "${displayName}" (${internalName}) with ID ${id}.`, tab: 'fields', filter: internalName })
              load()
            }}
            onSaved={(internalName, displayName) => {
              setNewColumn(null)
              setNotice({ text: `Saved column "${displayName}" (${internalName}).`, tab: 'fields', filter: internalName })
              load()
            }}
          />
        )}
        {schema && (
          <NewContentTypePanel
            isOpen={!!newCt}
            initial={newCt?.initial}
            editing={newCt?.editing}
            onCopy={(c) => setNewCt({ initial: contentTypeDraftFrom(c, schema) })}
            onDismiss={() => setNewCt(null)}
            run={run}
            schema={schema}
            onCreated={(id, name) => {
              setNewCt(null)
              setNotice({ text: `Created content type "${name}" with ID ${id}.`, tab: 'contenttypes', filter: id })
              load()
            }}
            onSaved={(id, name) => {
              setNewCt(null)
              setNotice({ text: `Saved content type "${name}".`, tab: 'contenttypes', filter: id })
              load()
            }}
          />
        )}
        {schema && (
          <ImportPanel isOpen={importOpen} onDismiss={() => setImportOpen(false)} run={run} schema={schema} onImported={() => load()} />
        )}
      </IonContent>
    </IonPage>
  )
}

export default ContentTypesPage
