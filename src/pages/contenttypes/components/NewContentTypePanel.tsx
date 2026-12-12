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
  contentTypePreviewXml,
  createContentType,
  IContentTypeDraft,
  newContentTypeDraft,
  newContentTypeId,
  validateContentType,
} from '../../../services/pnpTemplate/create'
import type { ISiteSchema } from '../../../services/pnpTemplate/model'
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
  onCreated: (id: string, name: string) => void
}

const NewContentTypePanel = ({ isOpen, onDismiss, run, schema, initial, onCreated }: INewContentTypePanelProps) => {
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
  }, [isOpen, initial])

  const update = (changes: Partial<IContentTypeDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const errors = useMemo(() => validateContentType(draft, schema), [draft, schema])
  const hasErrors = Object.keys(errors).length > 0
  const previewXml = useMemo(() => contentTypePreviewXml(draft, schema), [draft, schema])
  const err = (key: keyof typeof errors, value: string) => (value ? errors[key] : undefined)

  const parent = schema.contentTypes.find((c) => c.id.toUpperCase() === draft.parentId.toUpperCase())
  const inheritedIds = useMemo(() => new Set(parent?.fieldLinks.map((l) => l.id) ?? []), [parent])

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

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !busy && onDismiss()}
      type={PanelType.medium}
      headerText={initial ? 'Copy content type' : 'New content type'}
      isFooterAtBottom
      onRenderFooterContent={() => (
        <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
          <PrimaryButton
            text="Create"
            disabled={busy || hasErrors}
            onClick={() => setConfirming(true)}
          />
          <DefaultButton text="Cancel" disabled={busy} onClick={onDismiss} />
          {busy && <Spinner size={SpinnerSize.small} label="Creating…" labelPosition="right" />}
        </Stack>
      )}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        <SubsiteWarning schema={schema} what="content type" />
        {error && <MessageBar messageBarType={MessageBarType.error} isMultiline>{error}</MessageBar>}

        <ComboBox
          label="Parent content type"
          required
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
            required
            value={draft.id}
            errorMessage={err('id', draft.id)}
            description="The parent's ID + 00 + a GUID without dashes. Use the same ID on every site to keep them in sync."
            onChange={(_, v = '') => {
              setIdTouched(true)
              update({ id: v.trim() })
            }}
            styles={{ root: { flexGrow: 1 } }}
          />
          <IconButton
            iconProps={{ iconName: 'Refresh' }}
            title="New ID"
            styles={{ root: { marginBottom: 20 } }}
            onClick={() => {
              setIdTouched(false)
              update({ id: newContentTypeId(draft.parentId) })
            }}
          />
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

        {parent && parent.fieldLinks.length > 0 && (
          <Stack>
            <Label>From {parent.name}</Label>
            <Text variant="small" styles={{ root: { opacity: 0.7 } }}>
              {parent.fieldLinks.map((l) => l.name).join(', ')}
            </Text>
          </Stack>
        )}

        <Stack>
          <Label>Add columns</Label>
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

        <XmlPreview
          title="PnP template XML"
          note="Not sent to SharePoint: a content type is created with CSOM calls. This is how it looks in a PnP template, inside <pnp:ContentTypes>, for Invoke-PnPSiteTemplate."
          xml={previewXml}
        />
      </Stack>

      <Dialog
        hidden={!confirming}
        onDismiss={() => setConfirming(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: 'Create this content type?',
          subText: `"${draft.name.trim()}" will be created in ${schema.webTitle} under ${parent?.name ?? draft.parentId}, with ID ${draft.id}${
            draft.columns.length ? ` and ${draft.columns.length} column${draft.columns.length === 1 ? '' : 's'}` : ''
          }. The ID can't be changed afterwards.`,
        }}
      >
        <DialogFooter>
          <PrimaryButton text="Create" onClick={create} />
          <DefaultButton text="Cancel" onClick={() => setConfirming(false)} />
        </DialogFooter>
      </Dialog>
    </Panel>
  )
}

export default NewContentTypePanel
