import { useEffect, useMemo, useState } from 'react'
import {
  Checkbox,
  DefaultButton,
  Link,
  MessageBar,
  MessageBarType,
  Panel,
  PanelType,
  PrimaryButton,
  Spinner,
  Stack,
  Text,
} from '@fluentui/react'
import type { IResolvedSelection } from '../../../services/pnpTemplate/dependencies'
import { exportTemplate, powerShellCommand } from '../../../services/pnpTemplate/exportTemplate'
import type { ISiteSchema } from '../../../services/pnpTemplate/model'
import type { RunRequests } from '../../../services/pnpTemplate/transport'
import CodeView, { copyText, downloadText } from './CodeView'

interface IExportPanelProps {
  isOpen: boolean
  onDismiss: () => void
  run: RunRequests
  schema: ISiteSchema
  selection: IResolvedSelection
}

const generator = () => {
  try {
    return `SP Editor ${chrome.runtime.getManifest().version}`
  } catch {
    return 'SP Editor'
  }
}

const fileNameFor = (webTitle: string) =>
  `${(webTitle || 'site').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'site'}-template.xml`

/** Builds the PnP template for the selection, with what was added and why, and how to apply it. */
const ExportPanel = ({ isOpen, onDismiss, run, schema, selection }: IExportPanelProps) => {
  const [xml, setXml] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const [showAdded, setShowAdded] = useState(false)
  /** Added items the user unticked, as kind + id. */
  const [excluded, setExcluded] = useState<Set<string>>(new Set())

  useEffect(() => setExcluded((prev) => (prev.size ? new Set() : prev)), [selection])

  const effective = useMemo(
    () => ({
      ...selection,
      fields: selection.fields.filter((f) => !excluded.has('column' + f.id)),
      contentTypes: selection.contentTypes.filter((c) => !excluded.has('contentType' + c.id)),
    }),
    [selection, excluded]
  )
  const toggleAdded = (key: string, include: boolean) => {
    const next = new Set(excluded)
    if (include) next.delete(key)
    else next.add(key)
    setExcluded(next)
  }

  const fileName = useMemo(() => fileNameFor(schema.webTitle), [schema.webTitle])
  const command = useMemo(() => powerShellCommand(schema.webUrl, fileName), [schema.webUrl, fileName])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    setBusy(true)
    setError('')
    setXml('')
    setWarnings([])
    exportTemplate(run, schema, effective, generator())
      .then((result) => {
        if (cancelled) return
        setXml(result.xml)
        setWarnings(result.warnings)
      })
      .catch((e: any) => !cancelled && setError(e?.message || String(e)))
      .finally(() => !cancelled && setBusy(false))
    return () => {
      cancelled = true
    }
  }, [isOpen, run, schema, effective])

  const copy = (what: string, text: string) => {
    copyText(text)
    setCopied(what)
    setTimeout(() => setCopied(''), 1500)
  }

  return (
    <Panel isOpen={isOpen} onDismiss={onDismiss} type={PanelType.large} headerText="Export as PnP template" isLightDismiss>
      <Stack tokens={{ childrenGap: 12 }}>
        <Text>
          {effective.fields.length} site column{effective.fields.length === 1 ? '' : 's'} and {effective.contentTypes.length}{' '}
          content type{effective.contentTypes.length === 1 ? '' : 's'} from <b>{schema.webTitle}</b>.
        </Text>

        {selection.added.length > 0 && (
          <MessageBar messageBarType={MessageBarType.info} isMultiline>
            {selection.added.length} item{selection.added.length === 1 ? ' was' : 's were'} added because the selection
            needs {selection.added.length === 1 ? 'it' : 'them'}
            {excluded.size > 0 && <> ({excluded.size} unticked)</>}. Untick any you don't want.{' '}
            <Link onClick={() => setShowAdded(!showAdded)}>{showAdded ? 'Hide' : 'Show'}</Link>
            {showAdded && (
              <Stack tokens={{ childrenGap: 4 }} styles={{ root: { marginTop: 6 } }}>
                {selection.added.map((a) => {
                  const key = a.kind + a.id
                  return (
                    <Checkbox
                      key={key}
                      checked={!excluded.has(key)}
                      label={`${a.kind === 'column' ? 'Column' : 'Content type'} "${a.name}": ${a.reason}`}
                      onChange={(_, checked) => toggleAdded(key, !!checked)}
                    />
                  )
                })}
              </Stack>
            )}
          </MessageBar>
        )}

        {warnings.length > 0 && (
          <MessageBar messageBarType={MessageBarType.warning} isMultiline>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </MessageBar>
        )}

        {error && <MessageBar messageBarType={MessageBarType.error}>{error}</MessageBar>}
        {busy && <Spinner label="Building template…" />}

        {xml && (
          <>
            <Stack horizontal tokens={{ childrenGap: 8 }} verticalAlign="center">
              <PrimaryButton iconProps={{ iconName: 'Download' }} text="Download" onClick={() => downloadText(xml, fileName)} />
              <DefaultButton iconProps={{ iconName: 'Copy' }} text={copied === 'xml' ? 'Copied' : 'Copy XML'} onClick={() => copy('xml', xml)} />
              <Text variant="small">{fileName}</Text>
            </Stack>
            <CodeView value={xml} height={360} />
            <Text variant="mediumPlus">Apply with PnP PowerShell</Text>
            <Text variant="small">
              The file works with Invoke-PnPSiteTemplate. Columns and content types that already exist on the target are
              updated.
            </Text>
            <CodeView value={command} language="powershell" height={60} />
            <Stack horizontal>
              <DefaultButton
                iconProps={{ iconName: 'Copy' }}
                text={copied === 'ps' ? 'Copied' : 'Copy commands'}
                onClick={() => copy('ps', command)}
              />
            </Stack>
          </>
        )}
      </Stack>
    </Panel>
  )
}

export default ExportPanel
