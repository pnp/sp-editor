import { useEffect, useMemo, useState } from 'react'
import {
  ChoiceGroup,
  ComboBox,
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  Dropdown,
  IconButton,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  Spinner,
  SpinnerSize,
  Stack,
  TextField,
  Toggle,
} from '@fluentui/react'
import {
  buildFieldXml,
  COLUMN_KINDS,
  ColumnKind,
  createColumn,
  CURRENCIES,
  IColumnDraft,
  internalNameFrom,
  newColumnDraft,
  newGuid,
  validateColumn,
} from '../../../services/pnpTemplate/create'
import { prettyXml } from '../../../services/pnpTemplate/fieldSchema'
import type { ISiteSchema } from '../../../services/pnpTemplate/model'
import type { RunRequests } from '../../../services/pnpTemplate/transport'
import XmlPreview from './XmlPreview'
import SubsiteWarning from './SubsiteWarning'

interface INewColumnPanelProps {
  isOpen: boolean
  onDismiss: () => void
  run: RunRequests
  schema: ISiteSchema
  /** Prefilled draft, e.g. from "Copy as new". */
  initial?: IColumnDraft | null
  onCreated: (internalName: string, displayName: string, id: string) => void
}

const NewColumnPanel = ({ isOpen, onDismiss, run, schema, initial, onCreated }: INewColumnPanelProps) => {
  const [draft, setDraft] = useState<IColumnDraft>(newColumnDraft)
  const [nameTouched, setNameTouched] = useState(false)
  const [choicesText, setChoicesText] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    const start = initial ?? newColumnDraft()
    setDraft(start)
    setChoicesText(start.choices.join('\n'))
    setNameTouched(!!initial)
    setError('')
  }, [isOpen, initial])

  const update = (changes: Partial<IColumnDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const errors = useMemo(() => validateColumn(draft, schema), [draft, schema])
  const hasErrors = Object.keys(errors).length > 0
  // Show a field's error once it has a value; empty required fields just keep Create disabled.
  const err = (key: keyof IColumnDraft) => {
    const value = draft[key]
    const filled = Array.isArray(value) ? value.length > 0 : value !== '' && value !== undefined
    return filled ? errors[key] : undefined
  }

  const xml = useMemo(() => {
    try {
      return prettyXml(buildFieldXml(draft))
    } catch {
      return ''
    }
  }, [draft])

  const groups = useMemo(
    () => Array.from(new Set(schema.fields.map((f) => f.group).filter(Boolean))).sort().map((g) => ({ key: g, text: g })),
    [schema]
  )

  const create = async () => {
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      const created = await createColumn(run, draft)
      onCreated(created.internalName || draft.internalName, draft.displayName, created.id)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const isChoice = draft.kind === 'Choice' || draft.kind === 'MultiChoice'
  const isNumber = draft.kind === 'Number' || draft.kind === 'Currency'

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !busy && onDismiss()}
      type={PanelType.medium}
      headerText={initial ? 'Copy column' : 'New column'}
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
        <SubsiteWarning schema={schema} what="column" />
        {error && <MessageBar messageBarType={MessageBarType.error} isMultiline>{error}</MessageBar>}

        <TextField
          label="Display name"
          required
          value={draft.displayName}
          errorMessage={err('displayName')}
          onChange={(_, v = '') => update(nameTouched ? { displayName: v } : { displayName: v, internalName: internalNameFrom(v) })}
        />
        <TextField
          label="Internal name"
          required
          value={draft.internalName}
          errorMessage={err('internalName')}
          description="Used in code, formulas and URLs. It can't be changed after the column is created."
          onChange={(_, v = '') => {
            setNameTouched(true)
            update({ internalName: v })
          }}
        />
        <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 4 }}>
          <TextField
            label="ID"
            required
            value={draft.id}
            errorMessage={err('id')}
            onChange={(_, v = '') => update({ id: v.trim() })}
            styles={{ root: { flexGrow: 1 } }}
          />
          <IconButton iconProps={{ iconName: 'Refresh' }} title="New ID" onClick={() => update({ id: newGuid() })} />
        </Stack>
        <Dropdown
          label="Type"
          selectedKey={draft.kind}
          options={COLUMN_KINDS}
          onChange={(_, o) => o && update({ kind: o.key as ColumnKind })}
        />
        <ComboBox
          label="Group"
          required
          allowFreeform
          autoComplete="on"
          options={groups}
          text={draft.group}
          errorMessage={err('group')}
          onChange={(_, option, __, value) => update({ group: String(option?.key ?? value ?? '') })}
        />
        <TextField label="Description" multiline rows={2} value={draft.description} onChange={(_, v = '') => update({ description: v })} />
        <Toggle label="Require a value" checked={draft.required} onChange={(_, v) => update({ required: !!v })} />

        {draft.kind === 'Text' && (
          <TextField
            label="Maximum number of characters"
            type="number"
            value={String(draft.maxLength)}
            errorMessage={err('maxLength')}
            onChange={(_, v = '') => update({ maxLength: Number(v) })}
          />
        )}

        {draft.kind === 'Note' && (
          <>
            <TextField
              label="Lines shown when editing"
              type="number"
              value={String(draft.numLines)}
              errorMessage={err('numLines')}
              onChange={(_, v = '') => update({ numLines: Number(v) })}
            />
            <Toggle label="Rich text (bold, italics, links…)" checked={draft.richText} onChange={(_, v) => update({ richText: !!v })} />
          </>
        )}

        {isNumber && (
          <>
            <Stack horizontal tokens={{ childrenGap: 8 }}>
              <TextField label="Minimum" value={draft.min} errorMessage={err('min')} onChange={(_, v = '') => update({ min: v })} />
              <TextField label="Maximum" value={draft.max} errorMessage={err('max')} onChange={(_, v = '') => update({ max: v })} />
            </Stack>
            <Dropdown
              label="Decimal places"
              selectedKey={draft.decimals || 'auto'}
              options={[{ key: 'auto', text: 'Automatic' }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ key: String(n), text: String(n) }))]}
              onChange={(_, o) => o && update({ decimals: o.key === 'auto' ? '' : String(o.key) })}
            />
            {draft.kind === 'Number' && (
              <Toggle label="Show as percentage" checked={draft.percentage} onChange={(_, v) => update({ percentage: !!v })} />
            )}
            {draft.kind === 'Currency' && (
              <Dropdown
                label="Currency format"
                selectedKey={draft.currencyLcid}
                options={CURRENCIES.map((c) => ({ key: c.lcid, text: c.text }))}
                onChange={(_, o) => o && update({ currencyLcid: Number(o.key) })}
              />
            )}
          </>
        )}

        {draft.kind === 'Boolean' && (
          <Dropdown
            label="Default value"
            selectedKey={draft.booleanDefault ? 'yes' : 'no'}
            options={[
              { key: 'yes', text: 'Yes' },
              { key: 'no', text: 'No' },
            ]}
            onChange={(_, o) => o && update({ booleanDefault: o.key === 'yes' })}
          />
        )}

        {draft.kind === 'DateTime' && (
          <>
            <ChoiceGroup
              label="Include time"
              selectedKey={draft.dateOnly ? 'date' : 'datetime'}
              options={[
                { key: 'date', text: 'Date only' },
                { key: 'datetime', text: 'Date and time' },
              ]}
              onChange={(_, o) => o && update({ dateOnly: o.key === 'date' })}
            />
            <Toggle label="Default to today" checked={draft.defaultToday} onChange={(_, v) => update({ defaultToday: !!v })} />
          </>
        )}

        {isChoice && (
          <>
            <TextField
              label="Choices (one per line)"
              multiline
              rows={5}
              value={choicesText}
              errorMessage={err('choices')}
              onChange={(_, v = '') => {
                setChoicesText(v)
                const choices = v.split('\n').map((c) => c.trim()).filter(Boolean)
                update({ choices, choiceDefault: choices.includes(draft.choiceDefault) ? draft.choiceDefault : '' })
              }}
            />
            {draft.kind === 'Choice' && (
              <ChoiceGroup
                label="Display as"
                selectedKey={draft.choiceFormat}
                options={[
                  { key: 'Dropdown', text: 'Drop-down menu' },
                  { key: 'RadioButtons', text: 'Radio buttons' },
                ]}
                onChange={(_, o) => o && update({ choiceFormat: o.key as IColumnDraft['choiceFormat'] })}
              />
            )}
            <Toggle label="Allow fill-in choices" checked={draft.fillIn} onChange={(_, v) => update({ fillIn: !!v })} />
            <Dropdown
              label="Default value"
              selectedKey={draft.choiceDefault || 'none'}
              options={[{ key: 'none', text: '(None)' }, ...draft.choices.map((c) => ({ key: c, text: c }))]}
              onChange={(_, o) => o && update({ choiceDefault: o.key === 'none' ? '' : String(o.key) })}
            />
          </>
        )}

        {draft.kind === 'URL' && (
          <ChoiceGroup
            label="Format"
            selectedKey={draft.urlFormat}
            options={[
              { key: 'Hyperlink', text: 'Hyperlink' },
              { key: 'Image', text: 'Picture' },
            ]}
            onChange={(_, o) => o && update({ urlFormat: o.key as IColumnDraft['urlFormat'] })}
          />
        )}

        {(draft.kind === 'User' || draft.kind === 'UserMulti') && (
          <Toggle label="Allow SharePoint groups too" checked={draft.allowGroups} onChange={(_, v) => update({ allowGroups: !!v })} />
        )}

        <XmlPreview
          title="Schema XML"
          note="Sent to SharePoint as is. The same Field element goes inside <pnp:SiteFields> in a PnP template."
          xml={xml}
        />
      </Stack>

      <Dialog
        hidden={!confirming}
        onDismiss={() => setConfirming(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: 'Create this column?',
          subText: `"${draft.displayName}" (${draft.internalName}) will be created in ${schema.webTitle} with ID ${draft.id}. The internal name and ID can't be changed afterwards.`,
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

export default NewColumnPanel
