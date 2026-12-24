import { useMemo } from 'react'
import {
  Checkbox,
  CheckboxVisibility,
  DetailsList,
  DetailsListLayoutMode,
  GroupHeader,
  IColumn,
  IGroup,
  IGroupHeaderProps,
  SelectionMode,
  Text,
} from '@fluentui/react'

export interface ISchemaTableProps<T> {
  items: T[]
  columns: IColumn[]
  getKey: (item: T) => string
  getGroup: (item: T) => string
  /** Lower-case text the filter matches. */
  getSearchText: (item: T) => string
  filter: string
  selected: Set<string>
  onSelectionChange: (selected: Set<string>) => void
  onOpen: (item: T) => void
}

/** Items grouped by their group, with a checkbox per item and per group. */
function SchemaTable<T>(props: ISchemaTableProps<T>) {
  const { items, columns, getKey, getGroup, getSearchText, filter, selected, onSelectionChange, onOpen } = props

  const { visible, groups } = useMemo(() => {
    const text = filter.trim().toLowerCase()
    const matching = items
      .filter((item) => !text || getSearchText(item).includes(text) || getGroup(item).toLowerCase().includes(text))
      .sort((a, b) => getGroup(a).localeCompare(getGroup(b)))
    const result: IGroup[] = []
    matching.forEach((item, index) => {
      const name = getGroup(item) || '(no group)'
      const last = result[result.length - 1]
      if (last?.name === name) last.count++
      else result.push({ key: name, name, startIndex: index, count: 1, isCollapsed: !text })
    })
    return { visible: matching, groups: result }
  }, [items, filter, getGroup, getSearchText])

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(selected)
    for (const key of keys) {
      if (on) next.add(key)
      else next.delete(key)
    }
    onSelectionChange(next)
  }

  const selectColumn: IColumn = {
    key: 'select',
    name: '',
    minWidth: 24,
    maxWidth: 24,
    onRender: (item: T) => (
      <Checkbox
        checked={selected.has(getKey(item))}
        title="Include in export"
        onChange={(_, checked) => toggle([getKey(item)], !!checked)}
      />
    ),
  }

  return (
    <DetailsList
      items={visible}
      groups={groups}
      columns={[selectColumn, ...columns]}
      getKey={(item: T) => getKey(item)}
      selectionMode={SelectionMode.none}
      checkboxVisibility={CheckboxVisibility.hidden}
      layoutMode={DetailsListLayoutMode.justified}
      onItemInvoked={(item: T) => onOpen(item)}
      onShouldVirtualize={() => visible.length > 300}
      groupProps={{
        showEmptyGroups: false,
        onRenderHeader: (headerProps?: IGroupHeaderProps) => {
          const group = headerProps?.group
          if (!group) return null
          const keys = visible
            .slice(group.startIndex, group.startIndex + group.count)
            .map(getKey)
          const count = keys.filter((k) => selected.has(k)).length
          return (
            <GroupHeader
              {...headerProps}
              onRenderTitle={() => (
                <>
                  <Checkbox
                    checked={keys.length > 0 && count === keys.length}
                    indeterminate={count > 0 && count < keys.length}
                    disabled={keys.length === 0}
                    onChange={(_, checked) => toggle(keys, !!checked)}
                    styles={{ root: { marginRight: 8 } }}
                  />
                  <Text variant="mediumPlus">
                    {group.name} ({group.count})
                  </Text>
                </>
              )}
            />
          )
        },
      }}
    />
  )
}

export default SchemaTable
