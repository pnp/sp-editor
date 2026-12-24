import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Checkbox,
  ChoiceGroup,
  ComboBox,
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  Dropdown,
  DropdownMenuItemType,
  IDropdownOption,
  Link,
  IconButton,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  SearchBox,
  SelectableOptionMenuItemType,
  Spinner,
  SpinnerSize,
  Stack,
  Text,
  TextField,
  Toggle,
} from '@fluentui/react'
import {
  buildFieldXml,
  CALCULATED_RESULTS,
  CalculatedResult,
  checkFormula,
  ILookupTarget,
  isTaxonomyKind,
  ITaxonomyContext,
  ITermSetOption,
  buildNoteXml,
  noteNameFor,
  readTaxonomyContext,
  readTermSets,
  readLookupTargets,
  formulaColumns,
  COLUMN_KINDS,
  ColumnKind,
  createColumn,
  CURRENCIES,
  editColumnXml,
  IColumnDraft,
  updateColumn,
  internalNameFrom,
  newColumnDraft,
  newGuid,
  validateColumn,
} from '../../../services/pnpTemplate/create'
import { prettyXml } from '../../../services/pnpTemplate/fieldSchema'
import { fillSample, FORMULA_FUNCTIONS, FORMULA_SAMPLES } from '../../../services/pnpTemplate/formulaHelp'
import type { ISiteColumn, ISiteSchema } from '../../../services/pnpTemplate/model'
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
  /** The column being edited; initial is then its draft. */
  editing?: ISiteColumn | null
  onCreated: (internalName: string, displayName: string, id: string) => void
  onSaved?: (internalName: string, displayName: string) => void
  /** Editing: open the New form prefilled from this column. */
  onCopy?: (column: ISiteColumn) => void
}

const NewColumnPanel = ({ isOpen, onDismiss, run, schema, initial, editing, onCreated, onSaved, onCopy }: INewColumnPanelProps) => {
  const isEdit = !!editing
  const [draft, setDraft] = useState<IColumnDraft>(newColumnDraft)
  const [nameTouched, setNameTouched] = useState(false)
  const [choicesText, setChoicesText] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** Cursor position in the formula, where "Insert column" puts the reference. */
  const formulaCursor = useRef<number | null>(null)
  const [insertKey, setInsertKey] = useState(0)
  const [showFunctions, setShowFunctions] = useState(false)
  const [functionFilter, setFunctionFilter] = useState('')
  /** Columns of the picked lookup list; null while loading or before a list is picked. */
  const [lookupTargets, setLookupTargets] = useState<ILookupTarget[] | null>(null)
  const [lookupError, setLookupError] = useState('')
  /** Editing: also update the lists and libraries that use the column. */
  const [push, setPush] = useState(true)

  useEffect(() => {
    if (!isOpen) return
    const start = initial ?? newColumnDraft()
    setDraft(start)
    setChoicesText(start.choices.join('\n'))
    setNameTouched(!!initial)
    setError('')
    setPush(true)
  }, [isOpen, initial])

  const update = (changes: Partial<IColumnDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const errors = useMemo(() => validateColumn(draft, schema, isEdit), [draft, schema, isEdit])
  const hasErrors = Object.keys(errors).length > 0
  // Show a field's error once it has a value; empty required fields just keep Create disabled.
  const err = (key: keyof IColumnDraft) => {
    const value = draft[key]
    const filled = Array.isArray(value) ? value.length > 0 : value !== '' && value !== undefined
    return filled ? errors[key] : undefined
  }

  /** Term store details and term sets, read once when managed metadata is picked. */
  const [taxonomy, setTaxonomy] = useState<ITaxonomyContext | null>(null)
  const [termSets, setTermSets] = useState<ITermSetOption[] | null>(null)
  const [taxonomyError, setTaxonomyError] = useState('')
  const isTaxonomy = isTaxonomyKind(draft.kind)
  useEffect(() => {
    if (!isTaxonomy || (taxonomy && termSets)) return
    let cancelled = false
    setTaxonomyError('')
    Promise.all([readTaxonomyContext(run), readTermSets(run)])
      .then(([context, sets]) => {
        if (cancelled) return
        setTaxonomy(context)
        setTermSets(sets)
      })
      .catch((e: any) => !cancelled && setTaxonomyError(e?.message || String(e)))
    return () => {
      cancelled = true
    }
  }, [isTaxonomy, run, taxonomy, termSets])
  const termSetOptions = useMemo(() => {
    const options: { key: string; text: string; itemType?: SelectableOptionMenuItemType }[] = []
    for (const set of termSets ?? []) {
      if (!options.some((o) => o.key === 'h-' + set.group)) options.push({ key: 'h-' + set.group, text: set.group, itemType: SelectableOptionMenuItemType.Header })
      options.push({ key: set.id, text: set.name })
    }
    return options
  }, [termSets])

  /** Editing: the column's XML with the changes applied, or why that failed. */
  const edited = useMemo(() => {
    if (!editing) return null
    try {
      return { ...editColumnXml(editing.schemaXml, draft, schema), error: '' }
    } catch (e: any) {
      return { schemaXml: '', changes: [], error: e?.message || String(e) }
    }
  }, [editing, draft, schema])

  const xml = useMemo(() => {
    if (edited) return edited.schemaXml ? prettyXml(edited.schemaXml) : ''
    try {
      const field = prettyXml(buildFieldXml(draft, schema.fields, schema.webId, taxonomy ?? undefined))
      return isTaxonomyKind(draft.kind) ? `<!-- Hidden note column, created first -->\n${prettyXml(buildNoteXml(draft))}\n\n${field}` : field
    } catch {
      return ''
    }
  }, [draft, schema, taxonomy, edited])

  const groups = useMemo(
    () => Array.from(new Set(schema.fields.map((f) => f.group).filter(Boolean))).sort().map((g) => ({ key: g, text: g })),
    [schema]
  )

  const create = async () => {
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      const created = await createColumn(run, draft, schema.fields, schema.webId, taxonomy ?? undefined)
      onCreated(created.internalName || draft.internalName, draft.displayName, created.id)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!editing || !edited?.schemaXml) return
    setConfirming(false)
    setBusy(true)
    setError('')
    try {
      await updateColumn(run, schema, editing.id, edited.schemaXml, push)
      onSaved?.(editing.internalName, draft.displayName)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }
  const changeCount = edited?.changes.length ?? 0

  const usableColumns = useMemo(() => formulaColumns(schema.fields).map((f) => ({ key: f.id, text: f.title, title: f.internalName })), [schema])
  const trackCursor = (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    formulaCursor.current = (e.target as HTMLTextAreaElement).selectionStart
  }
  /** Inserts text at the formula cursor; caretBack moves the cursor back, e.g. inside "IF()". */
  const insertText = (text: string, caretBack = 0) => {
    const formula = draft.formula || '='
    const at = Math.max(formulaCursor.current ?? formula.length, formula.startsWith('=') ? 1 : 0)
    update({ formula: formula.slice(0, at) + text + formula.slice(at) })
    formulaCursor.current = at + text.length - caretBack
    setInsertKey((k) => k + 1)
  }

  const sampleOptions = useMemo(() => {
    const options: IDropdownOption[] = []
    for (const sample of FORMULA_SAMPLES) {
      if (!options.some((o) => o.key === 'h-' + sample.category))
        options.push({ key: 'h-' + sample.category, text: sample.category, itemType: DropdownMenuItemType.Header })
      options.push({ key: sample.key, text: sample.title })
    }
    return options
  }, [])
  const applySample = (key: string) => {
    const sample = FORMULA_SAMPLES.find((x) => x.key === key)
    if (!sample) return
    const formula = fillSample(sample, schema.fields)
    update({ formula, resultType: sample.resultType, decimals: sample.decimals ?? '', percentage: !!sample.percentage, dateOnly: true })
    formulaCursor.current = formula.length
    setInsertKey((k) => k + 1)
  }
  const formulaWarnings = draft.kind === 'Calculated' && draft.formula.trim() ? checkFormula(draft.formula, schema.fields).warnings : []
  const functions = FORMULA_FUNCTIONS.filter((f) => {
    const t = functionFilter.trim().toLowerCase()
    return !t || `${f.name} ${f.description} ${f.category}`.toLowerCase().includes(t)
  })

  const isLookup = draft.kind === 'Lookup' || draft.kind === 'LookupMulti'
  const lookupListId = isLookup ? draft.lookupListId : ''
  useEffect(() => {
    setLookupTargets(null)
    setLookupError('')
    if (!lookupListId) return
    let cancelled = false
    readLookupTargets(run, lookupListId)
      .then((targets) => {
        if (cancelled) return
        setLookupTargets(targets)
        // Keep the picked column if this list has it, else default to Title.
        setDraft((d) =>
          targets.some((t) => t.internalName === d.lookupShowField)
            ? d
            : { ...d, lookupShowField: targets.find((t) => t.internalName === 'Title')?.internalName ?? targets[0]?.internalName ?? '' }
        )
      })
      .catch((e: any) => !cancelled && setLookupError(e?.message || String(e)))
    return () => {
      cancelled = true
    }
  }, [run, lookupListId])
  const listOptions = useMemo(
    () => schema.lists.filter((l) => !l.hidden).sort((a, b) => a.title.localeCompare(b.title)).map((l) => ({ key: l.id, text: l.title, title: l.url })),
    [schema]
  )

  const isChoice = draft.kind === 'Choice' || draft.kind === 'MultiChoice'
  const isNumber = draft.kind === 'Number' || draft.kind === 'Currency'

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !busy && onDismiss()}
      type={PanelType.medium}
      headerText={editing ? `${editing.title} (${editing.internalName})` : initial ? 'Copy column' : 'New column'}
      isFooterAtBottom
      onRenderFooterContent={() => (
        <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
          {isEdit ? (
            <PrimaryButton
              text={changeCount ? `Save (${changeCount} ${changeCount === 1 ? 'change' : 'changes'})` : 'Save'}
              disabled={busy || hasErrors || !changeCount || !edited?.schemaXml}
              onClick={() => setConfirming(true)}
            />
          ) : (
            <PrimaryButton
              text="Create"
              disabled={busy || hasErrors || (isTaxonomy && !taxonomy)}
              onClick={() => setConfirming(true)}
            />
          )}
          <DefaultButton text={isEdit && !changeCount ? 'Close' : 'Cancel'} disabled={busy} onClick={onDismiss} />
          {editing && onCopy && (
            <DefaultButton
              iconProps={{ iconName: 'Copy' }}
              text="Copy as new"
              title="Open the New form prefilled from this column, with a new ID"
              disabled={busy}
              onClick={() => onCopy(editing)}
            />
          )}
          {busy && <Spinner size={SpinnerSize.small} label={isEdit ? 'Saving…' : 'Creating…'} labelPosition="right" />}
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
          required={!isEdit}
          disabled={isEdit}
          value={draft.internalName}
          errorMessage={err('internalName')}
          description={isEdit ? "Can't be changed." : "Used in code, formulas and URLs. It can't be changed after the column is created."}
          onChange={(_, v = '') => {
            setNameTouched(true)
            update({ internalName: v })
          }}
        />
        <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 4 }}>
          <TextField
            label="ID"
            required={!isEdit}
            disabled={isEdit}
            value={draft.id}
            errorMessage={err('id')}
            onChange={(_, v = '') => update({ id: v.trim() })}
            styles={{ root: { flexGrow: 1 } }}
          />
          {!isEdit && <IconButton iconProps={{ iconName: 'Refresh' }} title="New ID" onClick={() => update({ id: newGuid() })} />}
        </Stack>
        <Dropdown
          label="Type"
          disabled={isEdit}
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
        {draft.kind !== 'Calculated' && (
          <Toggle label="Require a value" checked={draft.required} onChange={(_, v) => update({ required: !!v })} />
        )}

        {isTaxonomy && (
          <>
            {taxonomyError && <MessageBar messageBarType={MessageBarType.error}>{taxonomyError}</MessageBar>}
            {!termSets && !taxonomyError && <Spinner size={SpinnerSize.small} label="Reading the term store…" labelPosition="right" />}
            {termSets && (
              <ComboBox
                label="Term set"
                disabled={isEdit}
                required
                autoComplete="on"
                placeholder={termSets.length ? 'Pick a term set' : 'No term sets found in the term store'}
                options={termSetOptions}
                selectedKey={draft.termSetId || null}
                errorMessage={err('termSetId')}
                onChange={(_, o) => o && update({ termSetId: String(o.key) })}
              />
            )}
            <Toggle
              label="Allow users to add new terms"
              checked={draft.allowFillIn}
              onChange={(_, v) => update({ allowFillIn: !!v })}
            />
            <Toggle
              label="Show the full path (e.g. Europe:Finland:Helsinki)"
              checked={draft.showPath}
              onChange={(_, v) => update({ showPath: !!v })}
            />
            {!isEdit && (
            <Stack horizontal verticalAlign="end" tokens={{ childrenGap: 4 }}>
              <TextField
                label="Hidden note column ID"
                value={draft.noteId}
                errorMessage={err('noteId')}
                description={`Created first as ${noteNameFor(draft.internalName || 'Name')}. SharePoint stores the column's values there as text.`}
                onChange={(_, v = '') => update({ noteId: v.trim() })}
                styles={{ root: { flexGrow: 1 } }}
              />
              <IconButton
                iconProps={{ iconName: 'Refresh' }}
                title="New ID"
                styles={{ root: { marginBottom: 20 } }}
                onClick={() => update({ noteId: newGuid() })}
              />
            </Stack>
            )}
          </>
        )}

        {isLookup && (
          <>
            <Dropdown
              label="Get information from"
              disabled={isEdit}
              required
              placeholder="Pick a list on this site"
              selectedKey={draft.lookupListId || null}
              options={listOptions}
              errorMessage={err('lookupListId')}
              onChange={(_, o) => o && update({ lookupListId: String(o.key) })}
            />
            {lookupError && <MessageBar messageBarType={MessageBarType.error}>{lookupError}</MessageBar>}
            {draft.lookupListId && !lookupTargets && !lookupError && <Spinner size={SpinnerSize.small} label="Reading the list's columns…" labelPosition="right" />}
            {lookupTargets && (
              <Dropdown
                label="In this column"
                required
                selectedKey={draft.lookupShowField || null}
                options={lookupTargets.map((t) => ({ key: t.internalName, text: `${t.title} (${t.internalName})` }))}
                errorMessage={err('lookupShowField')}
                onChange={(_, o) => o && update({ lookupShowField: String(o.key) })}
              />
            )}
            <Text variant="small" styles={{ root: { opacity: 0.8 } }}>
              The column points to this list by its ID, so it only works on this site. Exporting it to another site needs a list
              with the same title there.
            </Text>
          </>
        )}

        {draft.kind === 'Calculated' && (
          <>
            <Dropdown
              key={'sample' + insertKey}
              label="Start from a sample"
              placeholder="Pick a sample; it uses your own columns where it can"
              options={sampleOptions}
              onChange={(_, o) => o && applySample(String(o.key))}
            />
            <TextField
              label="Formula"
              required
              multiline
              rows={3}
              value={draft.formula}
              placeholder="=[Start date]+7"
              errorMessage={err('formula')}
              description='Refer to columns as [Column name]. Separate arguments with "," (";" also works and is converted). SharePoint checks the formula when the column is created.'
              onChange={(e, v = '') => {
                trackCursor(e as React.SyntheticEvent<HTMLTextAreaElement>)
                update({ formula: v })
              }}
              onSelect={trackCursor}
              onClick={trackCursor}
              onKeyUp={trackCursor}
              styles={{ field: { fontFamily: 'Consolas, Menlo, monospace' } }}
            />
            <ComboBox
              key={insertKey}
              label="Add a column to the formula"
              placeholder="Pick a column: [Its name] is added where the cursor is"
              autoComplete="on"
              options={usableColumns}
              onChange={(_, option) => option && insertText(`[${option.text}]`)}
            />
            {formulaWarnings.map((w) => (
              <MessageBar key={w} messageBarType={MessageBarType.warning} isMultiline>
                {w}
              </MessageBar>
            ))}
            <Link onClick={() => setShowFunctions(!showFunctions)}>
              {showFunctions ? 'Hide functions' : `Show functions (${FORMULA_FUNCTIONS.length})`}
            </Link>
            {showFunctions && (
              <Stack tokens={{ childrenGap: 6 }}>
                <SearchBox placeholder="Search functions, e.g. date or round" value={functionFilter} onChange={(_, v) => setFunctionFilter(v || '')} />
                <Stack
                  tokens={{ childrenGap: 10 }}
                  styles={{ root: { maxHeight: 300, overflowY: 'auto', padding: 8, border: '1px solid rgba(128,128,128,0.4)' } }}
                >
                  {functions.map((f) => (
                    <Stack key={f.name} tokens={{ childrenGap: 2 }}>
                      <Stack horizontal horizontalAlign="space-between" verticalAlign="center">
                        <Text styles={{ root: { fontFamily: 'Consolas, Menlo, monospace', fontWeight: 600 } }}>{f.syntax}</Text>
                        <Link onClick={() => insertText(`${f.name}()`, 1)}>Insert</Link>
                      </Stack>
                      <Text variant="small">{f.description}</Text>
                      <Text variant="small" styles={{ root: { fontFamily: 'Consolas, Menlo, monospace', opacity: 0.75 } }}>
                        {f.example}
                      </Text>
                    </Stack>
                  ))}
                  {functions.length === 0 && <Text variant="small">No function matches.</Text>}
                </Stack>
              </Stack>
            )}
            <Dropdown
              label="The data type returned from this formula is"
              selectedKey={draft.resultType}
              options={CALCULATED_RESULTS}
              onChange={(_, o) => o && update({ resultType: o.key as CalculatedResult })}
            />
            {(draft.resultType === 'Number' || draft.resultType === 'Currency') && (
              <Dropdown
                label="Decimal places"
                selectedKey={draft.decimals || 'auto'}
                options={[{ key: 'auto', text: 'Automatic' }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ key: String(n), text: String(n) }))]}
                onChange={(_, o) => o && update({ decimals: o.key === 'auto' ? '' : String(o.key) })}
              />
            )}
            {draft.resultType === 'Number' && (
              <Toggle label="Show as percentage" checked={draft.percentage} onChange={(_, v) => update({ percentage: !!v })} />
            )}
            {draft.resultType === 'Currency' && (
              <Dropdown
                label="Currency format"
                selectedKey={draft.currencyLcid}
                options={CURRENCIES.map((c) => ({ key: c.lcid, text: c.text }))}
                onChange={(_, o) => o && update({ currencyLcid: Number(o.key) })}
              />
            )}
            {draft.resultType === 'DateTime' && (
              <ChoiceGroup
                label="Include time"
                selectedKey={draft.dateOnly ? 'date' : 'datetime'}
                options={[
                  { key: 'date', text: 'Date only' },
                  { key: 'datetime', text: 'Date and time' },
                ]}
                onChange={(_, o) => o && update({ dateOnly: o.key === 'date' })}
              />
            )}
          </>
        )}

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

        {isEdit && (
          <Stack tokens={{ childrenGap: 8 }}>
            <Text variant="mediumPlus" styles={{ root: { fontWeight: 600 } }}>
              Changes
            </Text>
            {edited?.error && <MessageBar messageBarType={MessageBarType.error}>{edited.error}</MessageBar>}
            {changeCount === 0 && <Text variant="small">No changes yet.</Text>}
            {edited?.changes.map((c) => (
              <Text key={c.name} variant="small">
                <b>{c.name}</b>: {c.before === '' ? '(none)' : c.before} → {c.after === '' ? '(none)' : c.after}
              </Text>
            ))}
            <Checkbox
              label="Also update the lists and libraries that use this column"
              checked={push}
              onChange={(_, v) => setPush(!!v)}
            />
            <Text variant="small" styles={{ root: { opacity: 0.8 } }}>
              {push
                ? "Like SharePoint's own setting, this replaces changes made to the column in those lists."
                : 'Only the site column changes; lists keep their own copy as it is.'}
            </Text>
          </Stack>
        )}

        <XmlPreview
          title={isEdit ? (changeCount ? 'Schema XML after saving' : 'Schema XML') : 'Schema XML'}
          note={
            isEdit
              ? 'Only the changes above are written; everything else in the column stays as SharePoint has it.'
              : 'Sent to SharePoint as is. The same Field element goes inside <pnp:SiteFields> in a PnP template.'
          }
          xml={xml}
        />
      </Stack>

      <Dialog
        hidden={!confirming}
        onDismiss={() => setConfirming(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: isEdit ? 'Save changes to this column?' : 'Create this column?',
          subText: isEdit
            ? `${changeCount} ${changeCount === 1 ? 'change' : 'changes'} to "${editing?.title}" (${draft.internalName}) in ${schema.webTitle}${
                push ? ', also in the lists and libraries that use it.' : '. Lists using it are not changed.'
              }`
            : `"${draft.displayName}" (${draft.internalName}) will be created in ${schema.webTitle} with ID ${draft.id}. The internal name and ID can't be changed afterwards.`,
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

export default NewColumnPanel
