import { xmlEscape } from '../../../services/pnpTemplate/csom';
import { AddAppCatalogResult, SiteAddress, SiteSearchResult, SiteSuggestion } from './types';

const ADMIN_HOST = /^([a-z0-9-]+)-admin(\.sharepoint\.(?:com|us|cn))$/;

const hostOf = (url: string): string => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' ? hostname : '';
  } catch {
    return '';
  }
};

/** The host when the url is on a SharePoint admin site (national clouds included), otherwise ''. */
export function getAdminHost(url: string): string {
  const host = hostOf(url);
  return ADMIN_HOST.test(host) ? host : '';
}

/** Cuts a pasted address back to its site collection, or explains why it can't be used. */
export function parseSiteAddress(input: string, adminHost: string): SiteAddress {
  const trimmed = input.trim();
  if (!trimmed) {
    return { url: '', error: '' };
  }

  let parsed: URL;
  let segments: string[];
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    segments = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { url: '', error: 'This is not a valid address.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { url: '', error: 'This is not a valid address.' };
  }

  if (parsed.hostname === adminHost) {
    return { url: '', error: "The admin site itself can't have an app catalog. Enter the address of another site." };
  }
  const tenantHost = adminHost.replace(ADMIN_HOST, '$1$2');
  if (parsed.hostname !== tenantHost) {
    return { url: '', error: `The address must be on ${tenantHost}, the tenant of this admin site.` };
  }

  const [first = '', name] = segments;
  // Sharing links (/:u:/s/x/…) don't hold a normal site path, and must not fall back to the root site.
  if (/^:.*:$/.test(first)) {
    return { url: '', error: "This is a sharing link. Enter the site's own address." };
  }
  const managedPath = first.toLowerCase();
  if (managedPath === 'sites' || managedPath === 'teams') {
    if (!name) {
      return { url: '', error: `The site name is missing after /${managedPath}/.` };
    }
    if (/["*:<>?/\\|#%]/.test(name)) {
      return { url: '', error: 'This is not a valid site address.' };
    }
    return { url: `https://${tenantHost}/${managedPath}/${name}`, error: '' };
  }
  return { url: `https://${tenantHost}`, error: '' };
}

/** True when the input is a name to search for, false when it is (the start of) an address. */
export function isSearchText(input: string): boolean {
  const text = input.trim();
  return !!text && !/[/:]|\.sharepoint\./i.test(text) && !/^https?$/i.test(text);
}

/** Search query for sites whose title has the words, or whose address starts with the text. '' if too short. */
export function buildSiteQuery(input: string, adminHost: string): string {
  const words = input.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.join('').length < 2) {
    return '';
  }
  const root = `https://${adminHost.replace(ADMIN_HOST, '$1$2')}`;
  const title = words.map((word) => `Title:${word}*`).join(' AND ');
  const name = input.trim().replace(/[^\p{L}\p{N}._-]/gu, '');
  return (
    `contentclass:STS_Site AND Path:"${root}" AND ` +
    `((${title}) OR Path:"${root}/sites/${name}*" OR Path:"${root}/teams/${name}*")`
  );
}

/** Keeps the sites that can have an app catalog, without duplicates. */
export function toSuggestions(sites: SiteSuggestion[], adminHost: string, max = 6): SiteSuggestion[] {
  const found = new Map<string, SiteSuggestion>();
  sites.forEach((site) => {
    const { url } = parseSiteAddress(site.url, adminHost);
    const key = url.toLowerCase();
    if (url && !found.has(key)) {
      found.set(key, { title: site.title || url, url });
    }
  });
  return Array.from(found.values()).slice(0, max);
}

/** Runs in the admin tab, so it must not use anything defined outside this function. */
export async function searchSites(adminHost: string, query: string): Promise<SiteSearchResult> {
  try {
    if (window.location.hostname !== adminHost) {
      return { sites: [], error: `The tab is no longer on ${adminHost}.` };
    }
    const response = await fetch(
      window.location.origin +
        `/_api/search/query?querytext='${encodeURIComponent(query)}'&selectproperties='Title,Path'&rowlimit=30&trimduplicates=false`,
      {
        headers: {
          Accept: 'application/json;odata=nometadata',
          'X-ClientService-ClientTag': 'SPEDITOR',
        },
      }
    );
    if (!response.ok) {
      return { sites: [], error: `SharePoint answered ${response.status}.` };
    }
    const data = await response.json();
    const rows: { Cells: { Key: string; Value: string }[] }[] =
      data.PrimaryQueryResult?.RelevantResults?.Table?.Rows || [];
    return {
      sites: rows.map((row) => ({
        title: row.Cells.find((c) => c.Key === 'Title')?.Value || '',
        url: row.Cells.find((c) => c.Key === 'Path')?.Value || '',
      })),
    };
  } catch (ex: any) {
    return { sites: [], error: ex?.message || 'The request failed.' };
  }
}

/** Tenant.GetSiteByUrl(url).RootWeb.TenantAppCatalog.SiteCollectionAppCatalogsSites.Add(url) */
export function buildAddAppCatalogXml(siteUrl: string): string {
  const url = xmlEscape(siteUrl);
  return (
    `<Request AddExpandoFieldTypeSuffix="true" SchemaVersion="15.0.0.0" LibraryVersion="16.0.0.0" ApplicationName="SP Editor" xmlns="http://schemas.microsoft.com/sharepoint/clientquery/2009">` +
    `<Actions><ObjectPath Id="38" ObjectPathId="37" /><ObjectPath Id="40" ObjectPathId="39" /><ObjectPath Id="42" ObjectPathId="41" /><ObjectPath Id="44" ObjectPathId="43" /><ObjectPath Id="46" ObjectPathId="45" /><ObjectPath Id="48" ObjectPathId="47" /></Actions>` +
    `<ObjectPaths><Constructor Id="37" TypeId="{268004ae-ef6b-4e9b-8425-127220d84719}" />` +
    `<Method Id="39" ParentId="37" Name="GetSiteByUrl"><Parameters><Parameter Type="String">${url}</Parameter></Parameters></Method>` +
    `<Property Id="41" ParentId="39" Name="RootWeb" /><Property Id="43" ParentId="41" Name="TenantAppCatalog" /><Property Id="45" ParentId="43" Name="SiteCollectionAppCatalogsSites" />` +
    `<Method Id="47" ParentId="45" Name="Add"><Parameters><Parameter Type="String">${url}</Parameter></Parameters></Method></ObjectPaths></Request>`
  );
}

/** Runs in the admin tab, so it must not use anything defined outside this function. */
export async function addAppCatalog(adminHost: string, body: string): Promise<AddAppCatalogResult> {
  const readError = async (response: Response): Promise<AddAppCatalogResult> => {
    let message = '';
    try {
      const data = await response.json();
      const error = data['odata.error'] || data.error;
      message = error?.message?.value || error?.message || '';
    } catch {
      // Not JSON, so the status is all there is
    }
    return {
      success: false,
      message: message || `SharePoint answered ${response.status} ${response.statusText}`.trim(),
      accessDenied: response.status === 401 || response.status === 403,
    };
  };

  try {
    // The tab may have moved to another site after the popup or side panel was opened
    if (window.location.hostname !== adminHost) {
      return { success: false, message: `The tab is no longer on ${adminHost}.` };
    }

    const contextInfo = await fetch(window.location.origin + '/_api/contextinfo', {
      method: 'POST',
      headers: {
        Accept: 'application/json;odata=nometadata',
        'X-ClientService-ClientTag': 'SPEDITOR',
      },
    });
    if (!contextInfo.ok) {
      return await readError(contextInfo);
    }
    const digest = (await contextInfo.json()).FormDigestValue;

    const response = await fetch(window.location.origin + '/_vti_bin/client.svc/ProcessQuery', {
      method: 'POST',
      headers: {
        'X-RequestDigest': digest,
        'Content-Type': 'text/xml',
        'X-ClientService-ClientTag': 'SPEDITOR',
      },
      body,
    });
    if (!response.ok) {
      return await readError(response);
    }

    // CSOM errors come back with HTTP 200
    const result = await response.json();
    if (!Array.isArray(result) || !result[0] || result[0].ErrorInfo === undefined) {
      return { success: false, message: 'SharePoint gave an unexpected answer.' };
    }
    const errorInfo = result[0].ErrorInfo;
    if (errorInfo) {
      return {
        success: false,
        message: errorInfo.ErrorMessage || errorInfo.ErrorTypeName || 'Unknown error',
        accessDenied:
          errorInfo.ErrorTypeName === 'System.UnauthorizedAccessException' || errorInfo.ErrorCode === -2147024891,
        // The tenant app catalog lists each site once. The text can be translated, the type name isn't.
        alreadyAdded:
          /SPDuplicateValuesFoundException/.test(errorInfo.ErrorTypeName || '') ||
          /duplicate values.*\[Site Collection Id\]/i.test(errorInfo.ErrorMessage || ''),
      };
    }
    return { success: true };
  } catch (ex: any) {
    return { success: false, message: ex?.message || 'The request failed.' };
  }
}

/** What to add after SharePoint's own error message, if the cause is known. */
export function getErrorHint(result: AddAppCatalogResult): string {
  if (result.accessDenied) {
    return 'You need to be a SharePoint or Global Administrator, and possibly also a site admin of the tenant app catalog site.';
  }
  // "…null object. Object returned by the following call stack is null. "TenantAppCatalog RootWeb GetSiteByUrl …""
  // The text can be translated, the call stack isn't.
  if (/"\s*(get_)?TenantAppCatalog\b/.test(result.message || '')) {
    return 'The tenant must already have a tenant app catalog, and none was found. Create it first: open Apps under More features in the SharePoint admin center.';
  }
  return '';
}
