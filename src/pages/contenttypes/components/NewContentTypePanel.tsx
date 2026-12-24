import { useEffect, useMemo, useState } from 'react'
import {
  Checkbox,
  ComboBox,
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  IComboBoxOption,
  IconButton,
  ITag,
  Label,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  Spinner,
  SpinnerSize,
  Stack,
  TagPicker,
  Text,
  TextField,
} from '@fluentui/react'
import {
  contentTypeEdit,
  contentTypeEditPreviewXml,
  contentTypePreviewXml,
  createContentType,
  IContentTypeDraft,
  updateContentType,
  newContentTypeDraft,
  newContentTypeId,
  validateContentType,
} from '../../../services/pnpTemplate/create'
import type { IContentTypeInfo, ISiteSchema } from '../../../services/pnpTemplate/model'
import type { RunRequests } from '../../../services/pnpTemplate/transport'
import SubsiteWarning from './SubsiteWarning'
import XmlPreview from './XmlPreview'

interface INewContentTypePanelProps {
  isOpen: boolean
  onDismiss: () => void
  run: RunRequests
  schema: ISiteSchema
  /** Prefilled draft, e.g. from "Copy as new". */
  initial?: IContentTypeDraft | null
  /** The content type being edited; initial is then its draft. */
  editing?: IContentTypeInfo | null
  onCreated: (id: string, name: string) => void
  onSaved?: (id: string, name: string) => void
  /** Editing: open the New form prefilled from this content type. */
  onCopy?: (ct: IContentTypeInfo) => void
}

const NewContentTypePanel = ({ isOpen, onDismiss, run, schema, initial, editing, onCreated, onSaved, onCopy }: INewContentTypePanelProps) => {
  const isEdit = !!editing
  /** Editing: also update lists and child content types that use it. */
  const [push, setPush] = useState(true)
  const [draft, setDraft] = useState<IContentTypeDraft>(() => newContentTypeDraft())
  const [idTouched, setIdTouched] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    setDraft(initial ?? newContentTypeDraft())
    setIdTouched(false)
    setError('')
    setPush(true)
  }, [isOpen, initial])

  const update = (changes: Partial<IContentTypeDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const errors = useMemo(() => validateContentType(draft, schema, editing?.id), [draft, schema, editing])
  const hasErrors = Object.keys(errors).length > 0
  const edit = useMemo(() => (editing ? contentTypeEdit(editing, draft) : null), [editing, draft])
  const changeCount = edit?.changes.length ?? 0
  const previewXml = useMemo(
    () => (editing ? contentTypeEditPreviewXml(editing, draft) : contentTypePreviewXml(draft, schema)),
    [editing, draft, schema]
  )
  const err = (key: keyof typeof errors, value: string) => (value ? errors[key] : undefined)

  const parent = schema.contentTypes.find((c) => c.id.toUpperCase() === draft.parentId.toUpperCase())
  // Editing lists every column, inherited ones too.
  const inheritedIds = useMemo(() => new Set(isEdit ? [] : parent?.fieldLinks.map((l) => l.id) ?? []), [parent, isEdit])

  const parentOptions: IComboBoxOption[] = useMemo(
    () =>
      [...schema.contentTypes]
        .filter((c) => !c.sealed)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({ key: c.id, text: c.name, title: `${c.group} · ${c.id}` })),
    [schema]
  )
  const groups = useMemo(
    () => Array.from(new Set(schema.contentTypes.map((c) => c.group).filter(Boolean))).sort().map((g) => ({ key: g, text: g })),
    [schema]
  )

  const suggest = (text: string): ITag[] => {
    const t = text.trim().toLowerCase()
    const taken = new Set([...Array.from(inheritedIds), ...draft.columns.map((c) => c.id)])
    return schema.fields
      .filter((f) => !taken.has(f.id))
      .filter((f) => !t || `${f.title} ${f.internalName} ${f.group}`.toLowerCase().includes(t))
      .sort((a, b) => Number(a.builtIn) - Number(b.builtIn) || a.title.localeCompare(b.title))
      .slice(0, 40)
      .map((f) => ({ key: f.id, name: `${f.title} (${f.internalName})${f.builtIn ? ' · built-in' : ''}` }))
  }

  const addColumn = (tag?: ITag) => {
    const field = tag && schema.fields.find((f) => f.id === tag.key)
    if (field && !draft.columns.some((c) => c.id === field.id)) {
      update({
        columns: [...draft.columns, { id: field.id, internalName: field.internalName, title: field.title, required: false, hidden: false }],
      })
    }
    return null
  }

  const move = (index: number, delta: number) => {
    const columns = [...draft.columns]
    const [item] = columns.splice(index, 1)
    columns.splice(index + delta, 0, item)
    update({ columns })
  }

  const setColumn = (index: number, changes: Partial<IContentTypeDraft['columns'][number]>) =>
    update({ columns: draft.columns.map((c, i) => (i === index ? { ...c, ...changes } : c)) })

  const create = async () => {
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      const created = await createContentType(run, schema, draft)
      onCreated(created.id, draft.name.trim())
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!editing || !edit) return
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      await updateContentType(run, schema, editing, edit, push)
      onSaved?.(editing.id, draft.name.trim())
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !busy && onDismiss()}
      type={PanelType.medium}
      headerText={editing ? editing.name : initial ? 'Copy content type' : 'New content type'}
      isFooterAtBottom
      onRenderFooterContent={() => (
        <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
          {isEdit ? (
            <PrimaryButton
              text={changeCount ? `Save (${changeCount} ${changeCount === 1 ? 'change' : 'changes'})` : 'Save'}
              disabled={busy || hasErrors || !changeCount}
              onClick={() => setConfirming(true)}
            />
          ) : (
            <PrimaryButton text="Create" disabled={busy || hasErrors} onClick={() => setConfirming(true)} />
          )}
          <DefaultButton text={isEdit && !changeCount ? 'Close' : 'Cancel'} disabled={busy} onClick={onDismiss} />
          {editing && onCopy && (
            <DefaultButton
              iconProps={{ iconName: 'Copy' }}
              text="Copy as new"
              title="Open the New form prefilled from this content type, with a new ID"
              disabled={busy}
              onClick={() => onCopy(editing)}
            />
          )}
          {busy && <Spinner size={SpinnerSize.small} label={isEdit ? 'Saving…' : 'Creating…'} labelPosition="right" />}
        </Stack>
      )}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        <SubsiteWarning schema={schema} what="content type" />
        {error && <MessageBar messageBarType={MessageBarType.error} isMultiline>{error}</MessageBar>}
        {editing && (editing.sealed || editing.readOnly) && (
          <MessageBar messageBarType={MessageBarType.warning} isMultiline>
            SharePoint marks this content type as {editing.sealed ? 'sealed' : 'read only'}, so it will probably refuse changes.
          </MessageBar>
        )}

        <ComboBox
          label="Parent content type"
          disabled={isEdit}
          required={!isEdit}
          autoComplete="on"
          options={parentOptions}
          selectedKey={parent?.id ?? null}
          errorMessage={err('parentId', draft.parentId)}
          onChange={(_, option) => {
            if (!option) return
            const parentId = String(option.key)
            update(idTouched ? { parentId } : { parentId, id: newContentTypeId(parentId) })
          }}
        />
        <TextField label="Name" required value={draft.name} errorMessage={err('name', draft.name)} onChange={(_, v = '') => update({ name: v })} />
        <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 4 }}>
          <TextField
            label="ID"
            required={!isEdit}
            disabled={isEdit}
            value={draft.id}
            errorMessage={err('id', draft.id)}
            description={
              isEdit ? "Can't be changed." : "The parent's ID + 00 + a GUID without dashes. Use the same ID on every site to keep them in sync."
            }
            onChange={(_, v = '') => {
              setIdTouched(true)
              update({ id: v.trim() })
            }}
            styles={{ root: { flexGrow: 1 } }}
          />
          {!isEdit && (
            <IconButton
              iconProps={{ iconName: 'Refresh' }}
              title="New ID"
              styles={{ root: { marginBottom: 20 } }}
              onClick={() => {
                setIdTouched(false)
                update({ id: newContentTypeId(draft.parentId) })
              }}
            />
          )}
        </Stack>
        <ComboBox
          label="Group"
          required
          allowFreeform
          autoComplete="on"
          options={groups}
          text={draft.group}
          errorMessage={err('group', draft.group)}
          onChange={(_, option, __, value) => update({ group: String(option?.key ?? value ?? '') })}
        />
        <TextField label="Description" multiline rows={2} value={draft.description} onChange={(_, v = '') => update({ description: v })} />

        {!isEdit && parent && parent.fieldLinks.length > 0 && (
          <Stack>
            <Label>From {parent.name}</Label>
            <Text variant="small" styles={{ root: { opacity: 0.7 } }}>
              {parent.fieldLinks.map((l) => l.name).join(', ')}
            </Text>
          </Stack>
        )}

        <Stack>
          <Label>{isEdit ? `Columns (${draft.columns.length})` : 'Add columns'}</Label>
          <TagPicker
            onResolveSuggestions={(text) => suggest(text)}
            onEmptyResolveSuggestions={() => suggest('')}
            onItemSelected={addColumn}
            selectedItems={[]}
            pickerSuggestionsProps={{ noResultsFoundText: 'No matching site columns', suggestionsHeaderText: 'Site columns' }}
            inputProps={{ placeholder: 'Search site columns by name or group' }}
          />
        </Stack>

        {draft.columns.length > 0 && (
          <Stack tokens={{ childrenGap: 4 }}>
            {draft.columns.map((c, i) => (
              <Stack key={c.id} horizontal verticalAlign="center" tokens={{ childrenGap: 12 }}>
                <Text styles={{ root: { flexGrow: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }} title={c.internalName}>
                  {c.title}
                </Text>
                <Checkbox label="Required" checked={c.required} onChange={(_, v) => setColumn(i, { required: !!v })} />
                <Checkbox label="Hidden" checked={c.hidden} onChange={(_, v) => setColumn(i, { hidden: !!v })} />
                <IconButton iconProps={{ iconName: 'Up' }} title="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton iconProps={{ iconName: 'Down' }} title="Move down" disabled={i === draft.columns.length - 1} onClick={() => move(i, 1)} />
                <IconButton
                  iconProps={{ iconName: 'Cancel' }}
                  title="Remove"
                  onClick={() => update({ columns: draft.columns.filter((_, j) => j !== i) })}
                />
              </Stack>
            ))}
          </Stack>
        )}

        {isEdit && (
          <Stack tokens={{ childrenGap: 8 }}>
            <Text variant="mediumPlus" styles={{ root: { fontWeight: 600 } }}>
              Changes
            </Text>
            {changeCount === 0 && <Text variant="small">No changes yet.</Text>}
            {edit?.changes.map((c) => (
              <Text key={c} variant="small">
                {c}
              </Text>
            ))}
            <Checkbox
              label="Also update the lists and child content types that use it"
              checked={push}
              onChange={(_, v) => setPush(!!v)}
            />
            <Text variant="small" styles={{ root: { opacity: 0.8 } }}>
              {push
                ? "Like SharePoint's own setting, this replaces changes made to this content type in those lists and child content types."
                : 'Only this site content type changes; lists and child content types keep their own copy.'}
            </Text>
          </Stack>
        )}

        <XmlPreview
          title={isEdit ? (changeCount ? 'PnP template XML after saving' : 'PnP template XML') : 'PnP template XML'}
          note={
            isEdit
              ? 'Not sent to SharePoint: the changes above are saved with CSOM calls. This is how the content type looks in a PnP template.'
              : 'Not sent to SharePoint: a content type is created with CSOM calls. This is how it looks in a PnP template, inside <pnp:ContentTypes>, for Invoke-PnPSiteTemplate.'
          }
          xml={previewXml}
        />
      </Stack>

      <Dialog
        hidden={!confirming}
        onDismiss={() => setConfirming(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: isEdit ? 'Save changes to this content type?' : 'Create this content type?',
          subText: isEdit
            ? `${changeCount} ${changeCount === 1 ? 'change' : 'changes'} to "${editing?.name}" in ${schema.webTitle}${
                push ? ', also in the lists and child content types that use it.' : '. Lists and child content types are not changed.'
              }`
            : `"${draft.name.trim()}" will be created in ${schema.webTitle} under ${parent?.name ?? draft.parentId}, with ID ${draft.id}${
            draft.columns.length ? ` and ${draft.columns.length} column${draft.columns.length === 1 ? '' : 's'}` : ''
          }. The ID can't be changed afterwards.`,
        }}
      >
        <DialogFooter>
          <PrimaryButton text={isEdit ? 'Save' : 'Create'} onClick={isEdit ? save : create} />
          <DefaultButton text="Cancel" onClick={() => setConfirming(false)} />
        </DialogFooter>
      </Dialog>
    </Panel>
  )
}

export default NewContentTypePanel
