import { useState } from 'react'
import {
  DefaultButton,
  DetailsList,
  DetailsListLayoutMode,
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
} from '@fluentui/react'
import { CHECKS, ICheckResult, runCompatibilityChecks } from '../../../services/pnpTemplate/compatibilityChecks'
import type { RunRequests } from '../../../services/pnpTemplate/transport'

const statusIcon: Record<ICheckResult['status'], { icon: string; color: string }> = {
  pass: { icon: 'CompletedSolid', color: '#107c10' },
  fail: { icon: 'StatusErrorFull', color: '#d13438' },
  skipped: { icon: 'Blocked2', color: '#8a8886' },
}

const columns: IColumn[] = [
  {
    key: 'status',
    name: '',
    minWidth: 20,
    maxWidth: 20,
    onRender: (item: ICheckResult) => (
      <FontIcon iconName={statusIcon[item.status].icon} style={{ color: statusIcon[item.status].color, fontSize: 16 }} />
    ),
  },
  { key: 'title', name: 'Check', fieldName: 'title', minWidth: 200, maxWidth: 320, isMultiline: true },
  { key: 'detail', name: 'Result', fieldName: 'detail', minWidth: 200, isMultiline: true },
]

/** Tests on this site that every SharePoint call the import needs works from SP Editor. */
const ChecksPanel = ({ isOpen, onDismiss, run }: { isOpen: boolean; onDismiss: () => void; run: RunRequests }) => {
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<ICheckResult[] | null>(null)
  const [cleanup, setCleanup] = useState<string[]>([])
  const [error, setError] = useState('')

  const start = async () => {
    setRunning(true)
    setError('')
    setCleanup([])
    setResults(CHECKS.map((c) => ({ ...c, status: 'skipped', detail: 'Waiting…' })))
    try {
      const outcome = await runCompatibilityChecks(run, setResults)
      setResults(outcome.results)
      setCleanup(outcome.cleanup)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setRunning(false)
    }
  }

  const passed = results?.filter((r) => r.status === 'pass').length ?? 0

  return (
    <Panel
      isOpen={isOpen}
      onDismiss={() => !running && onDismiss()}
      type={PanelType.large}
      headerText="Compatibility checks"
      isLightDismiss={!running}
    >
      <Stack tokens={{ childrenGap: 12 }}>
        <MessageBar messageBarType={MessageBarType.warning}>
          These checks create site columns (including a managed metadata column linked to one of your term sets), a
          content type, a list and a view on the site open in this tab, all named "SPETest…", and delete them at the end. Use a test site; you need permission to manage lists and content types.
        </MessageBar>
        <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 12 }}>
          <PrimaryButton text="Run checks" disabled={running} onClick={start} />
          <DefaultButton text="Close" disabled={running} onClick={onDismiss} />
          {running && <Spinner size={SpinnerSize.small} label="Running checks…" labelPosition="right" />}
          {!running && results && (
            <Text>
              {passed} of {results.length} checks passed
            </Text>
          )}
        </Stack>
        {error && <MessageBar messageBarType={MessageBarType.error}>{error}</MessageBar>}
        {results && (
          <DetailsList
            items={results}
            columns={columns}
            selectionMode={SelectionMode.none}
            layoutMode={DetailsListLayoutMode.justified}
            onShouldVirtualize={() => false}
          />
        )}
        {cleanup.length > 0 && (
          <Stack tokens={{ childrenGap: 4 }}>
            <Text variant="mediumPlus">Cleanup</Text>
            {cleanup.map((line) => (
              <Text key={line} variant="small">
                {line}
              </Text>
            ))}
          </Stack>
        )}
      </Stack>
    </Panel>
  )
}

export default ChecksPanel
