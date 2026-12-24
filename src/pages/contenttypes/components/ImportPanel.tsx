import { useMemo, useRef, useState } from 'react'
import {
  Checkbox,
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
  Dialog,
  DialogFooter,
  DialogType,
  FontIcon,
  IColumn,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  SelectionMode,
  Spinner,
  SpinnerSize,
  Stack,
  Text,
  TextField,
} from '@fluentui/react'
import {
  applyPlan,
  ApplyStatus,
  buildPlan,
  IImportContext,
  IParsedTemplate,
  IPlanItem,
  parseTemplate,
  PlanAction,
  readImportContext,
} from '../../../services/pnpTemplate/importTemplate'
import type { ISiteSchema } from '../../../services/pnpTemplate/model'
import type { RunRequests } from '../../../services/pnpTemplate/transport'

interface IImportPanelProps {
  isOpen: boolean
  onDismiss: () => void
  run: RunRequests
  schema: ISiteSchema
  /** Called after applying, to reload the site's columns and content types. */
  onImported: () => void
}

const ACTION: Record<PlanAction, { label: string; icon: string; color: string }> = {
  create: { label: 'Create', icon: 'Add', color: '#107c10' },
  exists: { label: 'Already here', icon: 'CheckMark', color: '#8a8886' },
  conflict: { label: 'Conflict', icon: 'Warning', color: '#ca5010' },
  blocked: { label: 'Blocked', icon: 'Blocked2', color: '#d13438' },
}
const STATUS: Record<Exclude<ApplyStatus, 'running'>, { label: string; icon: string; color: string }> = {
  done: { label: 'Created', icon: 'CompletedSolid', color: '#107c10' },
  failed: { label: 'Failed', icon: 'StatusErrorFull', color: '#d13438' },
  skipped: { label: 'Skipped', icon: 'Blocked2', color: '#8a8886' },
}

const ImportPanel = ({ isOpen, onDismiss, run, schema, onImported }: IImportPanelProps) => {
  const [pasted, setPasted] = useState('')
  const [fileName, setFileName] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [template, setTemplate] = useState<IParsedTemplate | null>(null)
  const [ctx, setCtx] = useState<IImportContext | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<Map<string, { status: ApplyStatus; message?: string }>>(new Map())
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<{ done: number; failed: number; skipped: number } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const plan = useMemo(() => (template && ctx ? buildPlan(template, schema, ctx, excluded) : []), [template, ctx, schema, excluded])
  const toCreate = plan.filter((i) => i.action === 'create' && i.selected)
  const count = (action: PlanAction) => plan.filter((i) => i.action === action).length

  const reset = () => {
    setTemplate(null)
    setCtx(null)
    setWarnings([])
    setExcluded(new Set())
    setProgress(new Map())
    setResult(null)
    setError('')
  }

  const read = async (xml: string, name: string) => {
    reset()
    setFileName(name)
    setReading(true)
    try {
      const parsed = parseTemplate(xml)
      if (parsed.columns.length === 0 && parsed.contentTypes.length === 0)
        throw new Error('The template has no site columns or content types to import.')
      const loaded = await readImportContext(run, schema, parsed)
      setTemplate(parsed)
      setCtx(loaded.ctx)
      setWarnings(loaded.warnings)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setReading(false)
    }
  }

  const apply = async () => {
    setConfirming(false)
    setApplying(true)
    setProgress(new Map())
    try {
      const counts = await applyPlan(run, schema, plan, (key, status, message) =>
        setProgress((p) => new Map(p).set(key, { status, message }))
      )
      setResult(counts)
      onImported()
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setApplying(false)
    }
  }

  const toggle = (key: string, include: boolean) => {
    const next = new Set(excluded)
    if (include) next.delete(key)
    else next.add(key)
    setExcluded(next)
  }

  const columns: IColumn[] = [
    {
      key: 'select',
      name: '',
      minWidth: 24,
      maxWidth: 24,
      onRender: (i: IPlanItem) =>
        i.action === 'create' || excluded.has(i.key) ? (
          <Checkbox checked={i.selected} disabled={applying || !!result} onChange={(_, v) => toggle(i.key, !!v)} />
        ) : null,
    },
    {
      key: 'action',
      name: 'What happens',
      minWidth: 110,
      maxWidth: 130,
      onRender: (i: IPlanItem) => {
        const p = progress.get(i.key)
        if (p?.status === 'running') return <Spinner size={SpinnerSize.small} label="Creating…" labelPosition="right" />
        const look = p ? STATUS[p.status as Exclude<ApplyStatus, 'running'>] : ACTION[i.action]
        const label = !p && i.action === 'create' && !i.selected ? 'Unticked' : look.label
        return (
          <Stack horizontal tokens={{ childrenGap: 6 }} verticalAlign="center">
            <FontIcon iconName={look.icon} style={{ color: look.color }} />
            <Text>{label}</Text>
          </Stack>
        )
      },
    },
    { key: 'kind', name: 'Type', minWidth: 90, maxWidth: 100, onRender: (i: IPlanItem) => (i.kind === 'column' ? 'Column' : 'Content type') },
    { key: 'name', name: 'Name', fieldName: 'name', minWidth: 140, maxWidth: 220, isResizable: true },
    { key: 'detail', name: 'Internal name / ID', fieldName: 'detail', minWidth: 140, maxWidth: 260, isResizable: true },
    {
      key: 'reason',
      name: 'Details',
      minWidth: 200,
      isMultiline: true,
      onRender: (i: IPlanItem) => <Text variant="small">{progress.get(i.key)?.message ?? i.reason ?? ''}</Text>,
    },
  ]

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !applying && onDismiss()}
      type={PanelType.extraLarge}
      headerText="Import from a PnP template"
      isFooterAtBottom
      onRenderFooterContent={() => (
        <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
          {template && !result && (
            <PrimaryButton
              text={`Apply (${toCreate.length})`}
              disabled={applying || toCreate.length === 0}
              onClick={() => setConfirming(true)}
            />
          )}
          {template && (
            <DefaultButton
              text="Choose another file"
              disabled={applying}
              onClick={() => {
                reset()
                setPasted('')
                setFileName('')
              }}
            />
          )}
          <DefaultButton text="Close" disabled={applying} onClick={onDismiss} />
          {applying && <Spinner size={SpinnerSize.small} label="Applying…" labelPosition="right" />}
        </Stack>
      )}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        {!template && (
          <>
            <MessageBar messageBarType={MessageBarType.info} isMultiline>
              Import site columns and content types from a PnP provisioning template: a file exported here or with
              Get-PnPSiteTemplate. You see a plan first; nothing changes on {schema.webTitle} until you click Apply. Items
              already on this site are left as they are.
            </MessageBar>
            <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
              <PrimaryButton iconProps={{ iconName: 'OpenFile' }} text="Choose file" disabled={reading} onClick={() => fileInput.current?.click()} />
              {fileName && <Text>{fileName}</Text>}
              {reading && <Spinner size={SpinnerSize.small} label="Reading…" labelPosition="right" />}
            </Stack>
            <input
              ref={fileInput}
              type="file"
              accept=".xml,text/xml,application/xml"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) await read(await file.text(), file.name)
              }}
            />
            <TextField
              label="Or paste the XML"
              multiline
              rows={8}
              value={pasted}
              onChange={(_, v = '') => setPasted(v)}
              styles={{ field: { fontFamily: 'Consolas, Menlo, monospace', fontSize: 12 } }}
            />
            <Stack horizontal>
              <DefaultButton text="Read pasted XML" disabled={!pasted.trim() || reading} onClick={() => read(pasted, 'Pasted XML')} />
            </Stack>
          </>
        )}

        {error && <MessageBar messageBarType={MessageBarType.error} isMultiline>{error}</MessageBar>}

        {template && (
          <>
            <Text>
              <b>{fileName}</b>: {count('create')} to create, {count('exists')} already here, {count('conflict')} conflict
              {count('conflict') === 1 ? '' : 's'}, {count('blocked')} blocked.
            </Text>
            {template.skipped.length > 0 && (
              <MessageBar messageBarType={MessageBarType.info} isMultiline>
                The file also has {template.skipped.join(', ')}. Only site columns and content types are imported for now.
              </MessageBar>
            )}
            {template.templateCount > 1 && (
              <MessageBar messageBarType={MessageBarType.warning}>The file has {template.templateCount} templates; only the first is read.</MessageBar>
            )}
            {warnings.map((w) => (
              <MessageBar key={w} messageBarType={MessageBarType.warning} isMultiline>
                {w}
              </MessageBar>
            ))}
            {result && (
              <MessageBar messageBarType={result.failed ? MessageBarType.warning : MessageBarType.success} isMultiline>
                Done: {result.done} created{result.failed ? `, ${result.failed} failed` : ''}
                {result.skipped ? `, ${result.skipped} skipped because something they need failed` : ''}.
              </MessageBar>
            )}
            <DetailsList
              items={plan}
              columns={columns}
              selectionMode={SelectionMode.none}
              layoutMode={DetailsListLayoutMode.justified}
              onShouldVirtualize={() => false}
            />
          </>
        )}
      </Stack>

      <Dialog
        hidden={!confirming}
        onDismiss={() => setConfirming(false)}
        dialogContentProps={{
          type: DialogType.normal,
          title: 'Apply the import?',
          subText: `${toCreate.length} item${toCreate.length === 1 ? '' : 's'} will be created on ${schema.webTitle}, in the order shown. Nothing that's already on the site is changed.`,
        }}
      >
        <DialogFooter>
          <PrimaryButton text="Apply" onClick={apply} />
          <DefaultButton text="Cancel" onClick={() => setConfirming(false)} />
        </DialogFooter>
      </Dialog>
    </Panel>
  )
}

export default ImportPanel
