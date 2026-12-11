import {
  ActionButton,
  Checkbox,
  CheckboxVisibility,
  DetailsList,
  DetailsListLayoutMode,
  GroupHeader,
  IColumn,
  IDetailsList,
  IGroup,
  IGroupHeaderProps,
  IScrollablePaneStyles,
  IStackItemStyles,
  IStackStyles,
  Pivot,
  PivotItem,
  ScrollablePane,
  SearchBox,
  SelectionMode,
  Stack,
  Sticky,
  StickyPositionType,
} from '@fluentui/react';
import { Text } from '@fluentui/react';
import { allprops } from '../chrome/allprops';
import * as rootActions from '../../../store/home/actions';
import { setAiError, setAiPanelOpen, setAiPendingInput } from '../../../store/ai-assistant/actions';

import { useDispatch, useSelector } from 'react-redux';
import { IRootState } from '../../../store';
import SearchQueryForm from './searchqueryform';
import { useEffect, useMemo, useRef, useState } from 'react';
import { setSearchResults } from '../../../store/search/actions';
import { MessageBarColors } from '../../../store/home/types';

const SearchResults = () => {
  const {
    items,
    groups: rootGroups,
    searchResults,
    searchQuery,
    refinemenItems,
    refinemenGroups,
  } = useSelector((state: IRootState) => state.search);
  const [groups, setGroups] = useState(rootGroups);
  const { bridgeStatus } = useSelector((state: IRootState) => state.aiAuth);
  const isAuthenticated = bridgeStatus === 'ready';

  useEffect(() => {
    setGroups(rootGroups);
  }, [rootGroups]);

  const dispatch = useDispatch();
  const { isDark } = useSelector((state: IRootState) => state.home);

  // Filter that narrows the rows on screen; it never changes the search query.
  const [filter, setFilter] = useState('');
  const [selectedTab, setSelectedTab] = useState('results');
  // Off: match names only (property / refiner). On: values too.
  const [filterValues, setFilterValues] = useState(() => localStorage.getItem(FILTER_VALUES_KEY) === 'true');

  useEffect(() => {
    localStorage.setItem(FILTER_VALUES_KEY, String(filterValues));
  }, [filterValues]);
  // Groups the user collapsed while a filter is set (matching groups open by default).
  const [filterCollapsed, setFilterCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFilterCollapsed({});
  }, [filter]);

  const filterText = filter.trim().toLowerCase();

  const visibleResults = useMemo(() => {
    if (!filterText) return { items, groups, rowCount: 0 };
    const matches = (item: any) =>
      String(item.property ?? '').toLowerCase().includes(filterText) ||
      (filterValues && String(item.value ?? '').toLowerCase().includes(filterText));
    return filterGroupedRows(items, groups, (item, group) => item.DocId === group.key && matches(item), (group) => ({
      isCollapsed: !!filterCollapsed[group.key],
    }));
  }, [items, groups, filterText, filterValues, filterCollapsed]);

  const visibleRefinements = useMemo(() => {
    if (!filterText) return { items: refinemenItems, groups: refinemenGroups, rowCount: 0 };
    // Name = the refiner ("FileType" shows all its entries); values = the entries themselves.
    const matches = (item: any) =>
      [item.refinerName, ...(filterValues ? [item.refinementName, item.refinementValue, item.refinementToken] : [])].some(
        (v) => String(v ?? '').toLowerCase().includes(filterText)
      );
    return filterGroupedRows(
      refinemenItems,
      refinemenGroups,
      (item, group) => item.refinerName === group.name && matches(item),
      () => ({ isCollapsed: false })
    );
  }, [refinemenItems, refinemenGroups, filterText, filterValues]);

  const filterSummary = (() => {
    if (!filterText) return '';
    const visible = selectedTab === 'refinements' ? visibleRefinements : visibleResults;
    if (visible.groups.length === 0) return 'No matches';
    const rows = `${visible.rowCount} ${visible.rowCount === 1 ? 'row' : 'rows'}`;
    const unit = selectedTab === 'refinements' ? 'refiner' : 'result';
    return `${rows} in ${visible.groups.length} ${visible.groups.length === 1 ? unit : unit + 's'}`;
  })();

  const root = useRef<IDetailsList>(null);
  const root2 = useRef<IDetailsList>(null);

  const copyToClipboard = (value: string, message: string) => {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);

    dispatch(
      rootActions.setAppMessage({
        showMessage: true,
        message: message,
        color: MessageBarColors.success,
      })
    );
  };

  const addPropertyToAiPrompt = (item: any) => {
    if (!isAuthenticated) {
      dispatch(setAiError('Please set up the AI Assistant first (GitHub Copilot bridge required).'));
      dispatch(setAiPanelOpen(true));
      return;
    }

    if (!item || typeof item.property !== 'string') {
      return;
    }

    const prefill = `Property: ${item.property}\nValue: ${item.value ?? ''}\n`;
    dispatch(setAiPanelOpen(true));
    // Ensure first click always works: open panel, reset pending input,
    // then set the new prompt on the next frame.
    dispatch(setAiPendingInput(null));
    requestAnimationFrame(() => {
      dispatch(setAiPendingInput(prefill));
    });
  };

  const columns: IColumn[] = [
    {
      key: 'row',
      name: 'Row',
      fieldName: 'row',
      minWidth: 50,
      maxWidth: 50,
      isResizable: true,
    },
    {
      key: 'property',
      name: 'Property',
      fieldName: 'property',
      minWidth: 100,
      maxWidth: 200,
      isResizable: true,
    },
    {
      key: 'copyproperty',
      name: '',
      minWidth: 16,
      maxWidth: 16,
      isPadded: true,
      isResizable: false,
      onRender: (item) => (
        <ActionButton
          iconProps={{
            iconName: 'Copy',
            style: { width: '16px', height: '16px' },
            title: 'Copy property to clipboard',
          }}
          onClick={() => copyToClipboard(item.property, 'Property copied to clipboard')}
          styles={{
            root: {
              marginLeft: 'auto',
              backgroundColor: 'transparent',
              height: '6px', // Set a fixed height
              verticalAlign: 'middle', // Align the button to the center
              minWidth: 'auto', // Ensure the button width is minimal
            },
          }}
        ></ActionButton>
      ),
    },
    {
      key: 'value',
      name: 'Value',
      fieldName: 'value',
      minWidth: 100,
      isMultiline: true,
    },
    {
      key: 'copyvalue',
      name: '',
      minWidth: 16,
      maxWidth: 16,
      isPadded: true,
      isResizable: false,
      onRender: (item) => (
        <ActionButton
          iconProps={{ iconName: 'Copy', style: { width: '16px', height: '16px' }, title: 'Copy value to clipboard' }}
          onClick={() => copyToClipboard(item.value, 'Value copied to clipboard')}
          styles={{
            root: {
              marginLeft: 'auto',
              backgroundColor: 'transparent',
              height: '6px', // Set a fixed height
              verticalAlign: 'middle', // Align the button to the center
              minWidth: 'auto', // Ensure the button width is minimal
            },
          }}
        ></ActionButton>
      ),
    },
    {
      key: 'aiproperty',
      name: '',
      minWidth: 16,
      maxWidth: 16,
      isPadded: true,
      isResizable: false,
      onRender: (item) => (
        <ActionButton
          iconProps={{ iconName: 'Robot', style: { width: '16px', height: '16px' }, title: 'Add to prompt' }}
          title="Add to prompt"
          ariaLabel="Add field and value to AI prompt"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            addPropertyToAiPrompt(item);
          }}
          styles={{
            root: {
              marginLeft: 'auto',
              backgroundColor: 'transparent',
              height: '6px',
              verticalAlign: 'middle',
              minWidth: 'auto',
            },
          }}
        ></ActionButton>
      ),
    },
  ];

  // Add this near your other useState declarations
  const [refinementColumns] = useState<IColumn[]>([
    {
      key: 'row',
      name: 'Row',
      fieldName: 'row',
      minWidth: 50,
      maxWidth: 50,
      isResizable: true,
    },
    {
      key: 'refinementName',
      name: 'Refinement Name',
      fieldName: 'refinementName',
      minWidth: 100,
      maxWidth: 200,
      isResizable: true,
    },
    {
      key: 'refinementValue',
      name: 'Refinement Value',
      fieldName: 'refinementValue',
      minWidth: 100,
      maxWidth: 200,
      isResizable: true,
    },
    {
      key: 'refinementToken',
      name: 'Refinement Token',
      fieldName: 'refinementToken',
      minWidth: 100,
      isMultiline: true,
      isResizable: true,
    },
    {
      key: 'refinementCount',
      name: 'Count',
      fieldName: 'refinementCount',
      minWidth: 60,
      maxWidth: 80,
      isResizable: true,
    },
    {
      key: 'copyToken',
      name: '',
      minWidth: 16,
      maxWidth: 16,
      isPadded: true,
      isResizable: false,
      onRender: (item) => (
        <ActionButton
          iconProps={{
            iconName: 'Copy',
            style: { width: '16px', height: '16px' },
            title: 'Copy refinement token to clipboard',
          }}
          onClick={() => copyToClipboard(item.refinementToken, 'Refinement token copied to clipboard')}
          styles={{
            root: {
              marginLeft: 'auto',
              backgroundColor: 'transparent',
              height: '6px',
              verticalAlign: 'middle',
              minWidth: 'auto',
            },
          }}
        />
      ),
    },
  ]);

  // make columns sticky
  const renderHeader = (headerProps: any, defaultRender: any) => {
    return (
      <Sticky stickyPosition={StickyPositionType.Header} isScrollSynced={false}>
        {searchResults && (
          <div style={{ width: '100%', height: '100%', backgroundColor: isDark ? 'black' : 'white' }}>
            <Stack>
              <Text variant={'medium'}>
                {`Results, ${searchResults.TotalRows} hits in ${searchResults.ElapsedTime}ms. Total rows with duplicates ${searchResults.TotalRowsIncludingDuplicates}`}
              </Text>
              {(searchResults?.RawSearchResults as any)?.RelevantResults?.Properties?.results[1]?.Value !== '0' && (
                <Text variant={'medium'}>
                  {`QueryModification: ${
                    (searchResults.RawSearchResults as any)?.RelevantResults?.Properties?.results[1]?.Value
                  }`}
                </Text>
              )}{' '}
            </Stack>
          </div>
        )}
        {defaultRender(headerProps)}
      </Sticky>
    );
  };

  // Non-mutating styles definition
  const queryEditorStackStyles: IStackItemStyles = {
    root: {
      width: 310,
    },
  };

  const nonShrinkingStackItemStyles: IStackItemStyles = {
    root: {
      // width: "calc(100% - 600px)",
    },
  };

  // Mutating styles definition
  const stackStyles: IStackStyles = {
    root: {
      width: `100%`,
    },
  };

  const scrollablePaneStyles: IScrollablePaneStyles = {
    root: {
      marginTop: 50,
      marginRight: 20,
      marginLeft: 310,
    },
    stickyAbove: undefined,
    stickyBelow: undefined,
    stickyBelowItems: undefined,
    contentContainer: undefined,
  };
  const onToggleCollapse = (group?: IGroup) => {
    if (!group) return;

    if (filterText) {
      setFilterCollapsed((prev) => ({ ...prev, [group.key]: !group.isCollapsed }));
      return;
    }

    const newGroups = groups.map((g) => {
      if (g.key === group.key) {
        return { ...g, isCollapsed: !g.isCollapsed };
      }
      return g;
    });

    setGroups(newGroups); // Update the local groups state
    //dispatch(rootActions.setSearchQuery({ groups: newGroups })); // Dispatch the updated groups to the root state
  };

  return (
    <Stack enableScopedSelectors horizontal styles={stackStyles}>
      <Stack.Item disableShrink styles={queryEditorStackStyles}>
        <SearchQueryForm />
      </Stack.Item>
      <Stack.Item grow disableShrink styles={nonShrinkingStackItemStyles}>
        <div style={{ position: 'relative' }}>
          <Stack
            horizontal
            verticalAlign="center"
            tokens={{ childrenGap: 8 }}
            styles={{ root: { position: 'absolute', top: 6, right: 20, zIndex: 1 } }}
          >
            {filterSummary && (
              <Text variant="small" styles={{ root: { opacity: 0.75, whiteSpace: 'nowrap' } }}>
                {filterSummary}
              </Text>
            )}
            <SearchBox
              placeholder={
                selectedTab === 'refinements'
                  ? filterValues ? 'Filter refiners and values' : 'Filter refiners'
                  : filterValues ? 'Filter properties and values' : 'Filter properties'
              }
              ariaLabel="Filter search results"
              value={filter}
              onChange={(_, newValue) => setFilter(newValue ?? '')}
              onClear={() => setFilter('')}
              styles={{ root: { width: 250 } }}
            />
            <Checkbox
              label="Include values"
              checked={filterValues}
              onChange={(_, checked) => setFilterValues(!!checked)}
            />
          </Stack>
          <Pivot
            selectedKey={selectedTab}
            onLinkClick={(item) => item?.props.itemKey && setSelectedTab(item.props.itemKey)}
          >
            <PivotItem headerText="Search Results" itemKey="results">
              <div style={{ position: 'relative', height: 'calc(100vh - 150px)' }}>
                <ScrollablePane>
                  <DetailsList
                    isHeaderVisible={true}
                    onShouldVirtualize={() => false}
                    layoutMode={DetailsListLayoutMode.justified}
                    checkboxVisibility={CheckboxVisibility.hidden}
                    selectionMode={SelectionMode.single}
                    componentRef={root}
                    styles={{
                      root: {
                        width: '100%',
                      },
                    }}
                    items={visibleResults.items}
                    groups={visibleResults.groups}
                    columns={columns}
                    onRenderDetailsHeader={renderHeader}
                    groupProps={{
                      showEmptyGroups: true,
                      isAllGroupsCollapsed: false,
                      onRenderHeader: (props?: IGroupHeaderProps) => {
                        return (
                          <GroupHeader
                            {...props}
                            onRenderTitle={() => {
                              return (
                                <>
                                  <Text
                                    onClick={() => onToggleCollapse(props?.group!)}
                                    variant={'large'}
                                  >{`${props?.group?.name} (${props?.group?.count})`}</Text>
                                  <div
                                    style={{ flexGrow: 1, height: '100%' }}
                                    onClick={() => onToggleCollapse(props?.group!)}
                                  ></div>
                                  <ActionButton
                                    iconProps={{ iconName: 'OpenInNewTab' }}
                                    title={'open in new tab'}
                                    style={{
                                      marginLeft: 'auto',
                                      backgroundColor: 'transparent',
                                    }}
                                    onClick={() => {
                                      // look in all rows: a filter may hide the OriginalPath row
                                      const link = items.find(
                                        (o: any) => o.DocId === props?.group?.key && o.property === 'OriginalPath'
                                      )?.value;
                                      if (link) chrome.tabs.create({ url: link });
                                    }}
                                  />
                                  <ActionButton
                                    iconProps={{ iconName: 'AllApps' }}
                                    title={
                                      props?.group?.data?.hasSearchId === false
                                        ? 'No DocId, WorkId or IndexDocId available for this result'
                                        : 'Load all properties'
                                    }
                                    disabled={props?.group?.data?.hasSearchId === false}
                                    allowDisabledFocus
                                    style={{
                                      backgroundColor: 'transparent',
                                    }}
                                    onClick={() => {
                                      dispatch(rootActions.setLoading(true));
                                      chrome.scripting
                                        .executeScript({
                                          target: {
                                            tabId: chrome.devtools.inspectedWindow.tabId,
                                          },
                                          world: 'MAIN',
                                          args: [
                                          props?.group?.data?.searchIdQuery ?? `WorkId:${props?.group?.key}`,
                                          searchQuery.SourceId,
                                          chrome.runtime.getURL(''),
                                        ],
                                          func: allprops,
                                        })
                                        .then((injectionResults: any) => {
                                          const res = injectionResults[0].result as any;
                                          if (res?.errorMessage) {
                                            dispatch(
                                              rootActions.setAppMessage({
                                                showMessage: true,
                                                message: res.errorMessage,
                                                color: MessageBarColors.danger,
                                              })
                                            );
                                            dispatch(rootActions.setLoading(false));
                                          } else if (res) {

                                            // Extract the properties from the search results and sort them alphabetically
                                            const temp = res.PrimarySearchResults.flatMap((item: any) =>
                                              Object.entries(item).map(([property, value]) => ({
                                                // keep the group's key: the result's own DocId may be empty
                                                DocId: props?.group?.key,
                                                property,
                                                value,
                                              }))
                                            ).sort((a: any, b: any) => {
                                              return a.property.toLowerCase().localeCompare(b.property.toLowerCase());
                                            });

                                            // Find the highest key value in the existing items and add 1 to get the next key value
                                            const highestKey =
                                              items.reduce((maxKey, item) => Math.max(maxKey, parseInt(item.key)), 0) + 1;

                                            // Add row and key properties to the search results and create a new array
                                            const tempWithProps = temp.map((item: any, index: any) => ({
                                              row: index + 1,
                                              key: highestKey + index,
                                              ...item,
                                            }));

                                            // Remove the existing items with the same DocId as the current group and add the new items
                                            const newItems = items.filter((item) => item.DocId !== props?.group?.key);
                                            const newItems2 = newItems.concat(tempWithProps);

                                            // Update the groups with the new start index, count, and collapsed state
                                            const newGroups = groups.map((group) => ({
                                              ...group,
                                              startIndex: newItems2.findIndex((item) => item.DocId === group.key),
                                              count: newItems2.filter((item) => item.DocId === group.key).length,
                                              isCollapsed: group.key === props?.group?.key ? false : group.isCollapsed,
                                            }));

                                            // Update the search results and stop the loading spinner
                                            dispatch(setSearchResults(newItems2, newGroups, [], [], searchResults));
                                            dispatch(rootActions.setLoading(false));
                                          } else {
                                            //console.log('Injection failed: ', injectionResults);
                                            dispatch(rootActions.setLoading(false));
                                          }
                                        });
                                    }}
                                  />
                                </>
                              );
                            }}
                          />
                        );
                      },
                    }}
                  />
                </ScrollablePane>
              </div>
            </PivotItem>
            <PivotItem headerText="Refinement Results" itemKey="refinements">
              <div style={{ position: 'relative', height: 'calc(100vh - 150px)' }}>
                <ScrollablePane>
                  <DetailsList
                    isHeaderVisible={true}
                    onShouldVirtualize={() => false}
                    layoutMode={DetailsListLayoutMode.justified}
                    checkboxVisibility={CheckboxVisibility.hidden}
                    selectionMode={SelectionMode.single}
                    componentRef={root2}
                    styles={{
                      root: {
                        width: '100%',
                      },
                    }}
                    items={visibleRefinements.items}
                    groups={visibleRefinements.groups}
                    columns={refinementColumns}
                    onRenderDetailsHeader={renderHeader}
                    /*groupProps={{
                        onRenderHeader: (props: IGroupHeaderProps) => (
                          <GroupHeader {...props} onToggleCollapse={onToggleCollapse} />
                        ),
                      }}*/
                  />
                </ScrollablePane>
              </div>
            </PivotItem>
          </Pivot>
        </div>
      </Stack.Item>
    </Stack>
  );
};

const FILTER_VALUES_KEY = 'searchResultsFilterValues';

/**
 * Keeps the rows of each group that pass `keep`, drops groups left empty, and
 * recalculates each group's startIndex and count for the new item list.
 */
function filterGroupedRows(
  items: any[],
  groups: IGroup[],
  keep: (item: any, group: IGroup) => boolean,
  groupOverrides: (group: IGroup) => Partial<IGroup>
): { items: any[]; groups: IGroup[]; rowCount: number } {
  const visibleItems: any[] = [];
  const visibleGroups: IGroup[] = [];
  groups.forEach((group) => {
    const rows = items.filter((item) => keep(item, group));
    if (rows.length === 0) return;
    visibleGroups.push({ ...group, ...groupOverrides(group), startIndex: visibleItems.length, count: rows.length });
    visibleItems.push(...rows);
  });
  return { items: visibleItems, groups: visibleGroups, rowCount: visibleItems.length };
}

export default SearchResults;
