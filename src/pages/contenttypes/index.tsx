import { IonContent, IonPage } from '@ionic/react'
import { useState } from 'react'
import {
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
  PrimaryButton,
  SelectionMode,
  Spinner,
  SpinnerSize,
  Stack,
  Text,
} from '@fluentui/react'
import Header from '../../components/header'
import { executeRequests, ISpRequest, ISpResponse } from './chrome/executeRequests'
import { CHECKS, ICheckResult, runCompatibilityChecks } from '../../services/pnpTemplate/compatibilityChecks'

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
  { key: 'title', name: 'Check', fieldName: 'title', minWidth: 250, maxWidth: 420, isMultiline: true },
  { key: 'detail', name: 'Result', fieldName: 'detail', minWidth: 250, isMultiline: true },
]

const ContentTypesPage = () => {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<ICheckResult[] | null>(null)
  const [cleanup, setCleanup] = useState<string[]>([])
  const [error, setError] = useState('')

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

  const start = async () => {
    setConfirmOpen(false)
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
    <IonPage>
      <IonContent>
        <Header title="Columns & Content Types" showOnLoad={false} headline="" content="" />
        <Stack tokens={{ childrenGap: 12 }} styles={{ root: { padding: '0 20px 20px' } }}>
          <MessageBar messageBarType={MessageBarType.info}>
            Coming soon: export and import site columns, content types and lists as PnP provisioning templates. First,
            these checks test on this site that every SharePoint call the feature needs works from SP Editor. They create
            test items named "SPETest…" and delete them when done.
          </MessageBar>
          <Stack horizontal verticalAlign="center" tokens={{ childrenGap: 12 }}>
            <PrimaryButton text="Run compatibility checks" disabled={running} onClick={() => setConfirmOpen(true)} />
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
        <Dialog
          hidden={!confirmOpen}
          onDismiss={() => setConfirmOpen(false)}
          dialogContentProps={{
            type: DialogType.normal,
            title: 'Run checks on this site?',
            subText:
              'This creates two site columns, a content type, a list and a view on the site open in this tab, all named "SPETest…", and deletes them at the end. Use a test site, and you need permission to manage lists and content types there.',
          }}
        >
          <DialogFooter>
            <PrimaryButton text="Run checks" onClick={start} />
            <DefaultButton text="Cancel" onClick={() => setConfirmOpen(false)} />
          </DialogFooter>
        </Dialog>
      </IonContent>
    </IonPage>
  )
}

export default ContentTypesPage
