import {
  ActionButton,
  CommandBarButton,
  DefaultButton,
  Dialog,
  DialogFooter,
  DialogType,
  IDialogContentProps,
  IModalProps,
  Link,
  MessageBar,
  MessageBarType,
  PrimaryButton,
  Text,
  TextField,
  TooltipHost,
} from '@fluentui/react';
import { useEffect, useState } from 'react';
import { buttonStyles } from '../QuickLinkButton';
import {
  addAppCatalog,
  buildAddAppCatalogXml,
  buildSiteQuery,
  getErrorHint,
  isSearchText,
  parseSiteAddress,
  searchSites,
  toSuggestions,
} from './services';
import { AddAppCatalogResult, SiteSearchResult } from './types';

export interface IAddAppCatalogProps {
  tabId: number;
  /** '' when the active tab is not a SharePoint admin site: the action is then disabled */
  adminHost: string;
}

const modalProps: IModalProps = {
  isBlocking: false,
  styles: { main: { maxWidth: 450 } },
};
const dialogContentProps: IDialogContentProps = {
  type: DialogType.largeHeader,
  title: 'Add site collection app catalog',
  subText: 'Adds an app catalog to one site collection, so apps can be deployed to that site only.',
};

const AddAppCatalog = ({ tabId, adminHost }: IAddAppCatalogProps) => {
  const [hideDialog, setHideDialog] = useState(true);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AddAppCatalogResult | undefined>(undefined);

  const [search, setSearch] = useState<SiteSearchResult | undefined>(undefined);

  const { url } = parseSiteAddress(input, adminHost);
  const query = isSearchText(input) ? buildSiteQuery(input, adminHost) : '';
  const hint = result ? getErrorHint(result) : '';

  useEffect(() => {
    setSearch(undefined);
    if (!query) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      let found: SiteSearchResult;
      try {
        const injectionResults = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          args: [adminHost, query],
          func: searchSites,
        });
        found = injectionResults[0]?.result || { sites: [], error: 'No answer from the admin site.' };
      } catch (err) {
        found = { sites: [], error: err instanceof Error ? err.message : 'The request failed.' };
      }
      if (!cancelled) {
        setSearch({ ...found, sites: toSuggestions(found.sites, adminHost) });
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, tabId, adminHost]);

  const run = async () => {
    setRunning(true);
    setResult(undefined);
    try {
      const injectionResults = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [adminHost, buildAddAppCatalogXml(url)],
        func: addAppCatalog,
      });
      setResult(
        injectionResults[0]?.result || { success: false, message: 'No answer from the admin site. Reload the page and try again.' }
      );
    } catch (err) {
      setResult({ success: false, message: err instanceof Error ? err.message : 'Failed to add the app catalog' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <TooltipHost
        content={adminHost ? undefined : 'Go to the SharePoint admin site to use this (Quick links → Admin center)'}
        styles={{ root: { display: 'block' } }}
      >
        <CommandBarButton
          text={'Add site collection app catalog'}
          iconProps={{ iconName: 'AppIconDefaultList' }}
          styles={buttonStyles}
          disabled={!adminHost}
          allowDisabledFocus
          onClick={() => adminHost && setHideDialog(false)}
        />
      </TooltipHost>
      <Dialog
        hidden={hideDialog}
        onDismiss={() => setHideDialog(true)}
        dialogContentProps={dialogContentProps}
        modalProps={modalProps}
      >
        <TextField
          label="Site name or address"
          placeholder="Search by name, or paste an address"
          autoComplete="off"
          value={input}
          disabled={running}
          onChange={(e, value) => {
            setInput(value || '');
            setResult(undefined);
          }}
          onGetErrorMessage={(value) => (isSearchText(value) ? '' : parseSiteAddress(value, adminHost).error)}
          deferredValidationTime={500}
        />
        {query && !search && (
          <Text block variant="small" styles={{ root: { marginTop: 10 } }}>
            Searching…
          </Text>
        )}
        {query && search && search.sites.length === 0 && (
          <Text block variant="small" styles={{ root: { marginTop: 10 } }}>
            {search.error ? `Search failed: ${search.error}` : 'No sites found. A new site can take a while to show up.'}{' '}
            You can paste the site address instead.
          </Text>
        )}
        {query &&
          search?.sites.map((site) => (
            <ActionButton
              key={site.url}
              onClick={() => setInput(site.url)}
              styles={{
                root: { width: '100%', height: 'auto', padding: '6px 4px', textAlign: 'left' },
                flexContainer: { justifyContent: 'flex-start' },
              }}
            >
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Text block>{site.title}</Text>
                <Text block variant="small">
                  {site.url}
                </Text>
              </div>
            </ActionButton>
          ))}
        {url && !result?.success && !result?.alreadyAdded && (
          <Text block styles={{ root: { marginTop: 10, overflowWrap: 'anywhere' } }}>
            The app catalog will be added to: <strong>{url}</strong>
          </Text>
        )}
        {result && (
          <MessageBar
            isMultiline
            styles={{ root: { marginTop: 10 } }}
            messageBarType={
              result.success
                ? MessageBarType.success
                : result.alreadyAdded
                ? MessageBarType.warning
                : MessageBarType.error
            }
          >
            {result.success ? (
              <>
                App catalog added.{' '}
                <Link href={`${url}/AppCatalog`} target="_blank">
                  Open the app catalog
                </Link>{' '}
                The library can take a moment to appear.
              </>
            ) : result.alreadyAdded ? (
              <>
                This site already has an app catalog. Nothing was changed.{' '}
                <Link href={`${url}/AppCatalog`} target="_blank">
                  Open the app catalog
                </Link>
                <div style={{ marginTop: 8 }}>SharePoint's answer: {result.message}</div>
              </>
            ) : (
              <>
                {result.message}
                {hint && <div style={{ marginTop: 8 }}>{hint}</div>}
              </>
            )}
          </MessageBar>
        )}
        <DialogFooter>
          <PrimaryButton onClick={run} text={running ? 'Adding…' : 'Add app catalog'} disabled={!url || running || result?.alreadyAdded} />
          <DefaultButton onClick={() => setHideDialog(true)} text="Close" />
        </DialogFooter>
      </Dialog>
    </>
  );
};

export default AddAppCatalog;
