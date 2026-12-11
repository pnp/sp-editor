import { ActionButton, CommandBar, DefaultButton, Dialog, DialogFooter, DialogType, Link, Panel, PanelType, PrimaryButton, Stack, Text, TextField } from '@fluentui/react';
import { useDispatch, useSelector } from 'react-redux';
import { IRootState } from '../../../store';
import { runsearch } from '../chrome/runsearch';
import { deleteSearchQuery, saveSearchQuery, setAllQueries, setOptionsPanel, setSearchQuery, setSearchResults } from '../../../store/search/actions';
import * as rootActions from '../../../store/home/actions';
import { MessageBarColors } from '../../../store/home/types';
import { currentpageallprops } from '../chrome/currentpageallprops';
import { reindexweb } from '../chrome/reindexweb';
import { useCallback, useEffect, useState } from 'react';
import { ISearchHistory } from '../../../store/search/types';
import { replaceDateTokens } from './searchqueryform';
import { getSearchId, NO_SEARCH_ID_PREFIX } from '../searchId';

const SearchCommands = () => {
  const dispatch = useDispatch();

  const { searchQuery, optionsPanel, searchHistory } = useSelector((state: IRootState) => state.search);
  const [showSaveQueryDialog, setShowSaveQueryDialog] = useState(false);
  const [showSearchHistoryPanel, setShowSearchHistoryPanel] = useState(false);
  const [queryName, setQueryName] = useState('');

  const executeSearch = useCallback((queryToExecute = searchQuery) => {
    dispatch(rootActions.setLoading(true));

    const modifiedQuery = { ...queryToExecute };
    modifiedQuery.Querytext = replaceDateTokens(queryToExecute.Querytext ?? '');
    modifiedQuery.QueryTemplate = replaceDateTokens(queryToExecute.QueryTemplate ?? '');

    console.log('[SP Editor] Executing search with query:', modifiedQuery);

    chrome.scripting
      .executeScript({
        target: { tabId: chrome.devtools.inspectedWindow.tabId },
        world: 'MAIN',
        args: [modifiedQuery, chrome.runtime.getURL('')],
        func: runsearch,
      })
      .then((injectionResults) => {
        console.log('[SP Editor] Injection results:', injectionResults);
        handleInjectionResults(injectionResults, dispatch);
      })
      .catch((err) => {
        console.error('[SP Editor] Script execution failed:', err);
        dispatch(rootActions.setLoading(false));
        dispatch(
          rootActions.setAppMessage({
            showMessage: true,
            message: `Script execution failed: ${err.message}`,
            color: MessageBarColors.danger,
          })
        );
      });
  }, [dispatch, searchQuery]);

   useEffect(() => {
     const storedQueries = localStorage.getItem('searchHistory');
     if (storedQueries) {
       const parsedQueries = JSON.parse(storedQueries);
       dispatch(setAllQueries(parsedQueries));
     }
   }, []);

   useEffect(() => {
    const onExecuteSearch = (event: Event) => {
      const customEvent = event as CustomEvent<{ query?: typeof searchQuery }>;
      if (customEvent.detail?.query) {
        executeSearch(customEvent.detail.query);
      } else {
        executeSearch(searchQuery);
      }
    };

    window.addEventListener('sp-editor-execute-search', onExecuteSearch as EventListener);
    return () => {
      window.removeEventListener('sp-editor-execute-search', onExecuteSearch as EventListener);
    };
  }, [executeSearch, searchQuery]);
 
  const indexWebOnClick = () => {
    dispatch(rootActions.setLoading(true));
    chrome.scripting
      .executeScript({
        target: { tabId: chrome.devtools.inspectedWindow.tabId },
        world: 'MAIN',
        args: [chrome.runtime.getURL('')],
        func: reindexweb,
      })
      .then((injectionResults) => {
        if (injectionResults[0].result) {
          const res = injectionResults[0].result as any;
          if (res.errorMessage) {
            dispatch(
              rootActions.setAppMessage({
                showMessage: true,
                message: res.errorMessage,
                color: MessageBarColors.danger,
              })
            );
          } else {
            dispatch(
              rootActions.setAppMessage({
                showMessage: true,
                message: 'Reindexing complete',
                color: MessageBarColors.success,
              })
            );
          }
          dispatch(rootActions.setLoading(false));
        }
      });
  };

  return (
    <>
      <CommandBar
        items={[
          {
            key: 'Search',
            onRender: () => (
              <PrimaryButton
                text="Search"
                allowDisabledFocus
                styles={{ root: { marginTop: 6, marginRight: 6 } }}
                onClick={() => executeSearch(searchQuery)}
              />
            ),
          },
          {
            key: 'Options',
            text: 'Options',
            iconProps: { iconName: 'CheckList' },
            onClick: () => {
              dispatch(setOptionsPanel(!optionsPanel));
            },
          },
          {
            key: 'Save',
            text: 'Save query',
            iconProps: { iconName: 'Save' },
            onClick: () => {
              setShowSaveQueryDialog(true);
            },
          },
          {
            key: 'Load',
            text: 'View queries',
            iconProps: { iconName: 'OfflineStorage' },
            onClick: () => {
              setShowSearchHistoryPanel(true);
            },
          },
        ]}
        farItems={[
          {
            key: 'SearchPage',
            text: 'Search Current Page',
            iconProps: { iconName: 'SearchAndApps' },
            onClick: () => {
              dispatch(rootActions.setLoading(true));
              chrome.scripting
                .executeScript({
                  target: { tabId: chrome.devtools.inspectedWindow.tabId },
                  world: 'MAIN',
                  args: [chrome.runtime.getURL('')],
                  func: currentpageallprops,
                })
                .then((injectionResults) => handleInjectionResults(injectionResults, dispatch));
            },
          },
          {
            key: 'IndexWeb',
            text: 'Reindex Current Web',
            iconProps: { iconName: 'SiteScan' },
            onClick: () => indexWebOnClick(),
          },
        ]}
      />
      <Dialog
        dialogContentProps={{
          type: DialogType.normal,
          title: 'Save query',
          closeButtonAriaLabel: 'Close',
        }}
        onDismiss={() => {
          setShowSaveQueryDialog(false);
          setQueryName('');
        }}
        hidden={!showSaveQueryDialog}
      >
        <TextField label="Query name" value={queryName} onChange={(e, newValue) => setQueryName(newValue ?? '')} />
        <DialogFooter>
          <PrimaryButton
            onClick={() => {
              const newSearchHistory: ISearchHistory = {
                ...searchQuery,
                queryName: queryName,
              };
              dispatch(saveSearchQuery(newSearchHistory));
              setShowSaveQueryDialog(false);
              setQueryName('');
            }}
            text="Save"
            disabled={!queryName}
          />{' '}
          <DefaultButton
            onClick={() => {
              setShowSaveQueryDialog(false);
              setQueryName('');
            }}
            text="Cancel"
          />
        </DialogFooter>
      </Dialog>
      <Panel
        isOpen={showSearchHistoryPanel}
        onDismiss={() => setShowSearchHistoryPanel(false)}
        type={PanelType.smallFixedFar}
        headerText="Saved Search Queries"
        closeButtonAriaLabel="Close"
        isLightDismiss={true}
        styles={{ content: { paddingLeft: 0, paddingRight: 0 } }}
      >
        <Stack>
          {searchHistory.map((query: ISearchHistory, index) => (
            <Stack horizontal key={index} styles={{ root: { width: '100%' } }}>
              <Stack.Item align="start" grow>
                <ActionButton
                  iconProps={{ iconName: 'SearchBookmark' }}
                  onClick={() => {
                    const { queryName, ...searchQueryWithoutName } = query;
                    dispatch(setSearchQuery(searchQueryWithoutName));
                    setShowSearchHistoryPanel(false);
                  }}
                  text={query.queryName}
                  styles={{ root: { display: 'inline-block', width: '100%', textAlign: 'start' } }}
                />
              </Stack.Item>
              <Stack.Item align="end">
                <ActionButton
                  iconProps={{ iconName: 'Delete' }}
                  onClick={() => {
                    dispatch(deleteSearchQuery(index));
                  }}
                />
              </Stack.Item>
            </Stack>
          ))}
        </Stack>
      </Panel>
    </>
  );

  function handleInjectionResults(injectionResults: any, dispatch: Function) {
    if (injectionResults[0].result) {
      const res = injectionResults[0].result as any;
      if (res.errorMessage) {
        dispatch(
          rootActions.setAppMessage({
            showMessage: true,
            message: res.errorMessage,
            color: MessageBarColors.danger,
          })
        );
        dispatch(setSearchResults([], [], [], [], undefined));
      } else {
        var items: any[] = [];
        var groups: any[] = [];
        var uniqueKey = 0;
        var startIndex = 0;
        //console.log('Refiners: ', res.Refiners.Refiners.results);
       
              // Map refiners
      var refinersItems: any[] = [];
      var refinersGroups: any[] = [];
      var refinersUniqueKey = 0;
      var refinersStartIndex = 0;
      
      if (res.Refiners && res.Refiners.Refiners && res.Refiners.Refiners.results) {
        res.Refiners.Refiners.results.forEach((refiner: any) => {
          if (refiner.Entries && refiner.Entries.results) {
            // Create a group for each refiner
            refinersGroups.push({
              key: refiner.Name || `refiner-${refinersStartIndex}`,
              name: refiner.Name || "Unknown Refiner",
              startIndex: refinersStartIndex,
              count: refiner.Entries.results.length,
              level: 0,
              isCollapsed: true,
            });
            
            // Map each entry in the refiner
            const refinementItems = refiner.Entries.results.map((entry: any, index: number) => ({
              key: refinersUniqueKey++,
              refinementName: entry.RefinementName || "",
              refinementValue: entry.RefinementValue || "",
              refinementCount: entry.RefinementCount || "0",
              refinementToken: entry.RefinementToken || "",
              refinerName: refiner.Name || "Unknown Refiner",
              row: index + 1
            }));
            
            refinersItems = [...refinersItems, ...refinementItems];
            refinersStartIndex += refiner.Entries.results.length;
          }
        });
      }

        res.PrimarySearchResults.forEach((item: any, resultIndex: number) => {
          // Group key: DocId, else WorkId, else IndexDocId. With none, "Load all properties"
          // can't find the result again, so it gets a placeholder key.
          const searchId = getSearchId(item);
          const groupKey = searchId?.value ?? `${NO_SEARCH_ID_PREFIX}${resultIndex}`;
          const temp = Object.keys(item)
            .map((name) => ({
              DocId: groupKey,
              property: name,
              value: item[name],
            }))
            .sort((a, b) => a.property.toLowerCase().localeCompare(b.property.toLowerCase()));

          const newItems = temp.map((tempItem, i) => ({
            row: i + 1,
            key: uniqueKey++,
            property: tempItem.property,
            value: tempItem.value,
            DocId: tempItem.DocId,
          }));

          items = [...items, ...newItems];

          groups.push({
            key: groupKey,
            name: item.Title,
            data: { hasSearchId: !!searchId, searchIdQuery: searchId?.query },
            startIndex: startIndex,
            count: Object.keys(item).length,
            level: 0,
            isCollapsed: true,
          });

          startIndex += Object.keys(item).length;
        });

        dispatch(setSearchResults(items, groups, refinersItems, refinersGroups, res));
      }
    } else {
      //console.log('Injection failed: ', injectionResults);
    }
    dispatch(rootActions.setLoading(false));
  }
};

export default SearchCommands;