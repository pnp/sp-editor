/**
 * "Load all properties" has to find a search result again by an id. SharePoint
 * sometimes leaves DocId empty, so the fallbacks are WorkId (the same value as
 * DocId) and then IndexDocId (a different number, queried by its own property).
 */

/** Placeholder group key prefix for results that have no usable id. */
export const NO_SEARCH_ID_PREFIX = '__no-search-id-';

export interface ISearchId {
  /** The id value; it is the group key. */
  value: string;
  /** Querytext that finds the result by this id. */
  query: string;
}

const isSet = (v: any) => v !== undefined && v !== null && String(v).trim() !== '';

/** DocId of a search result, else its WorkId, else its IndexDocId. */
export const getSearchId = (item: any): ISearchId | undefined => {
  // DocId and WorkId hold the same value, so both are queried as WorkId.
  if (isSet(item?.DocId)) return { value: String(item.DocId).trim(), query: `WorkId:${String(item.DocId).trim()}` };
  if (isSet(item?.WorkId)) return { value: String(item.WorkId).trim(), query: `WorkId:${String(item.WorkId).trim()}` };
  if (isSet(item?.IndexDocId))
    return { value: String(item.IndexDocId).trim(), query: `IndexDocId:${String(item.IndexDocId).trim()}` };
  return undefined;
};
