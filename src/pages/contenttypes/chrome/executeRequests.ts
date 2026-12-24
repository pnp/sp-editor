/**
 * Runs SharePoint REST and CSOM requests in the inspected page, as the signed-in user.
 *
 * This function is injected with chrome.scripting.executeScript, so it must stay
 * self-contained: no imports, no references to anything outside its own body.
 * All logic (what to request, what the answers mean) lives in the panel; this only
 * sends the requests in order and returns the raw results.
 */

export interface ISpRequest {
  /** HTTP verb. MERGE and DELETE are sent as POST with X-HTTP-Method. */
  method: 'GET' | 'POST' | 'PATCH' | 'MERGE' | 'DELETE'
  /** Path relative to the web URL, e.g. "_api/web/fields" or "_vti_bin/client.svc/ProcessQuery". */
  url: string
  /** Request body: JSON text for REST, XML for CSOM. */
  body?: string
  /** True for a CSOM ProcessQuery request: sends XML and reads ErrorInfo from the answer. */
  csom?: boolean
  /** OData flavour for REST: 'nometadata' (default) or 'verbose' (needed for __metadata bodies). */
  odata?: 'nometadata' | 'verbose'
  /** Label shown in results, for the caller's own bookkeeping. */
  label?: string
}

export interface ISpResponse {
  label?: string
  ok: boolean
  status: number
  /** Parsed JSON answer (REST object, or the CSOM result array). */
  data: any
  error?: string
}

/**
 * @param requests     sent one after another, in order
 * @param stopOnError  stop at the first failed request
 * @param targetWebUrl web to send them to (same tenant); defaults to the inspected page's web
 */
export const executeRequests = (requests: ISpRequest[], stopOnError: boolean = true, targetWebUrl?: string) => {
  const getPageContext = (): Promise<any> => {
    if ((window as any)._spPageContextInfo) {
      return Promise.resolve((window as any)._spPageContextInfo)
    }
    if ((window as any).moduleLoaderPromise) {
      return (window as any).moduleLoaderPromise.then((e: any) => {
        ;(window as any)._spPageContextInfo = e.context._pageContext._legacyPageContext
        return (window as any)._spPageContextInfo
      })
    }
    return Promise.resolve(null)
  }

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  // Throttling: retry 429/503 like PnP's ExecuteQueryRetry (Retry-After, else doubling from 500 ms).
  const fetchWithRetry = async (url: string, init: RequestInit): Promise<Response> => {
    let delay = 500
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, init)
      if ((res.status !== 429 && res.status !== 503) || attempt >= 5) return res
      const retryAfter = Number(res.headers.get('Retry-After'))
      await sleep(retryAfter > 0 ? retryAfter * 1000 : delay)
      delay *= 2
    }
  }

  const restError = (data: any): string | undefined =>
    data?.['odata.error']?.message?.value || data?.error?.message?.value || data?.error?.message || undefined

  return getPageContext().then(async (pageContext) => {
    const webUrl: string = targetWebUrl || pageContext?.webAbsoluteUrl
    if (!webUrl) {
      return { success: false, results: [] as ISpResponse[], errorMessage: 'This page has no SharePoint context.' }
    }
    const base = webUrl.endsWith('/') ? webUrl : webUrl + '/'

    let digest = ''
    const getDigest = async () => {
      if (digest) return digest
      const res = await fetch(base + '_api/contextinfo', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json;odata=nometadata' },
      })
      const data = await res.json()
      digest = data.FormDigestValue
      return digest
    }

    const results: ISpResponse[] = []
    for (const req of requests) {
      const headers: Record<string, string> = { 'X-ClientService-ClientTag': 'SPEDITOR' }
      let method: string = req.method
      if (req.csom) {
        headers['Content-Type'] = 'text/xml'
        headers.Accept = 'application/json'
      } else {
        const odata = req.odata || 'nometadata'
        headers.Accept = `application/json;odata=${odata}`
        if (req.body !== undefined) headers['Content-Type'] = `application/json;odata=${odata}`
      }
      if (req.method === 'MERGE' || req.method === 'DELETE') {
        headers['X-HTTP-Method'] = req.method
        headers['IF-MATCH'] = '*'
        method = 'POST'
      }
      if (req.method === 'PATCH') headers['IF-MATCH'] = '*'
      if (method !== 'GET') headers['X-RequestDigest'] = await getDigest()

      let response: ISpResponse
      try {
        const res = await fetchWithRetry(base + req.url, {
          method,
          credentials: 'include',
          headers,
          body: req.body,
        })
        const text = await res.text()
        let data: any = null
        try {
          data = text ? JSON.parse(text) : null
        } catch {
          data = text
        }
        if (req.csom) {
          const errorMessage = Array.isArray(data) ? data[0]?.ErrorInfo?.ErrorMessage : undefined
          response = {
            label: req.label,
            ok: res.ok && Array.isArray(data) && !errorMessage,
            status: res.status,
            data,
            error: errorMessage || (res.ok ? undefined : `HTTP ${res.status}`),
          }
        } else {
          response = {
            label: req.label,
            ok: res.ok,
            status: res.status,
            data,
            error: res.ok ? undefined : restError(data) || `HTTP ${res.status}`,
          }
        }
      } catch (e: any) {
        response = { label: req.label, ok: false, status: 0, data: null, error: e?.message || String(e) }
      }

      results.push(response)
      if (!response.ok && stopOnError) break
    }

    return { success: results.every((r) => r.ok), results, errorMessage: '' }
  })
}
