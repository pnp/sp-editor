/** How the template code talks to SharePoint: the panel passes in a function that runs requests in the page. */
import type { ISpRequest, ISpResponse } from '../../pages/contenttypes/chrome/executeRequests'

export type { ISpRequest, ISpResponse }

/** Runs requests in order in the inspected page; with stopOnError, stops at the first failure. */
export type RunRequests = (requests: ISpRequest[], stopOnError?: boolean) => Promise<ISpResponse[]>
