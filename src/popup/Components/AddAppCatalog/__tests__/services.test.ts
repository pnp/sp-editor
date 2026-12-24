import {
  addAppCatalog,
  buildAddAppCatalogXml,
  buildSiteQuery,
  getAdminHost,
  getErrorHint,
  isSearchText,
  parseSiteAddress,
  searchSites,
  toSuggestions,
} from '../services';

const ADMIN = 'contoso-admin.sharepoint.com';
const ROOT = 'https://contoso.sharepoint.com';

describe('getAdminHost', () => {
  it.each([
    ['https://contoso-admin.sharepoint.com/_layouts/15/online/AdminHome.aspx#/home', 'contoso-admin.sharepoint.com'],
    ['https://Contoso-Admin.sharepoint.com', 'contoso-admin.sharepoint.com'],
    ['https://contoso-admin.sharepoint.us/', 'contoso-admin.sharepoint.us'],
    ['https://contoso-admin.sharepoint.cn/', 'contoso-admin.sharepoint.cn'],
  ])('accepts %s', (url, host) => expect(getAdminHost(url)).toBe(host));

  it.each([
    '',
    'chrome://extensions',
    'https://contoso.sharepoint.com/sites/x',
    'https://contoso-my.sharepoint.com',
    'https://contoso.sharepoint.com/?u=contoso-admin.sharepoint.com',
    'https://contoso-admin.sharepoint.com.example.com',
    'https://example.com',
  ])('rejects "%s"', (url) => expect(getAdminHost(url)).toBe(''));
});

describe('parseSiteAddress', () => {
  it.each([
    [`${ROOT}/sites/x`, `${ROOT}/sites/x`],
    [`  ${ROOT}/sites/x/  `, `${ROOT}/sites/x`],
    [`${ROOT}/teams/x`, `${ROOT}/teams/x`],
    [`${ROOT}/sites/x?web=1#top`, `${ROOT}/sites/x`],
    [`${ROOT}/sites/x/SitePages/Home.aspx?a=b`, `${ROOT}/sites/x`],
    [`${ROOT}/sites/x/Shared%20Documents/Forms/AllItems.aspx`, `${ROOT}/sites/x`],
    [`${ROOT}/Sites/MySite/subweb`, `${ROOT}/sites/MySite`],
    [`${ROOT}/sites/R&D`, `${ROOT}/sites/R&D`],
    ['contoso.sharepoint.com/sites/x', `${ROOT}/sites/x`],
    ['http://CONTOSO.sharepoint.com/sites/x', `${ROOT}/sites/x`],
    [ROOT, ROOT],
    [`${ROOT}/`, ROOT],
    [`${ROOT}/SitePages/Home.aspx`, ROOT],
    [`${ROOT}/?a=/sites/x`, ROOT],
  ])('cleans "%s"', (input, url) => expect(parseSiteAddress(input, ADMIN)).toEqual({ url, error: '' }));

  it('keeps the national cloud domain', () => {
    expect(parseSiteAddress('https://contoso.sharepoint.us/sites/x', 'contoso-admin.sharepoint.us').url).toBe(
      'https://contoso.sharepoint.us/sites/x'
    );
  });

  it('gives no error for an empty field', () => {
    expect(parseSiteAddress('  ', ADMIN)).toEqual({ url: '', error: '' });
  });

  it.each([
    ['https://fabrikam.sharepoint.com/sites/x', /must be on contoso\.sharepoint\.com/],
    ['https://contoso.sharepoint.us/sites/x', /must be on/],
    ['https://contoso-my.sharepoint.com/personal/x', /must be on/],
    ['https://contoso.sharepoint.com@example.com/sites/x', /must be on/],
    ['https://contoso-admin.sharepoint.com/sites/x', /admin site itself/],
    [`${ROOT}/sites/`, /name is missing/],
    [`${ROOT}/teams`, /name is missing/],
    [`${ROOT}/:u:/s/x/abc123`, /sharing link/],
    [`${ROOT}/sites/a%2Fb`, /not a valid site address/],
    [`${ROOT}/sites/%E0%A4%A`, /not a valid address/],
    ['ftp://contoso.sharepoint.com/sites/x', /not a valid address/],
    ['my site', /not a valid address/],
  ])('refuses "%s"', (input, error) => {
    const result = parseSiteAddress(input, ADMIN);
    expect(result.url).toBe('');
    expect(result.error).toMatch(error);
  });
});

it('escapes the address in both places of the request', () => {
  const xml = buildAddAppCatalogXml(`${ROOT}/sites/R&D`);
  expect(xml.split(`<Parameter Type="String">${ROOT}/sites/R&amp;D</Parameter>`)).toHaveLength(3);
});

describe('addAppCatalog', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const answer = (body: unknown, status = 200) => ({
    ok: status < 400,
    status,
    statusText: '',
    json: async () => body,
  });
  const run = (...answers: unknown[]) => {
    const mock = jest.fn();
    answers.forEach((a) => mock.mockResolvedValueOnce(a));
    global.fetch = mock as any;
    return addAppCatalog(window.location.hostname, '<Request />');
  };
  const digest = answer({ FormDigestValue: 'digest' });

  it('succeeds when ErrorInfo is null, and sends the digest', async () => {
    expect(await run(digest, answer([{ ErrorInfo: null }]))).toEqual({ success: true });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[1];
    expect(url).toBe(`${window.location.origin}/_vti_bin/client.svc/ProcessQuery`);
    expect(init.headers).toMatchObject({ 'X-RequestDigest': 'digest', 'Content-Type': 'text/xml' });
  });

  it('reports a CSOM error that comes with HTTP 200', async () => {
    const result = await run(digest, answer([{ ErrorInfo: { ErrorMessage: 'Nope', ErrorCode: -1 } }]));
    expect(result).toMatchObject({ success: false, message: 'Nope', accessDenied: false });
    expect(getErrorHint(result)).toBe('');
  });

  it('explains access denied', async () => {
    const errorInfo = { ErrorMessage: 'Pääsy estetty', ErrorTypeName: 'System.UnauthorizedAccessException' };
    const result = await run(digest, answer([{ ErrorInfo: errorInfo }]));
    expect(result.message).toBe('Pääsy estetty');
    expect(getErrorHint(result)).toMatch(/Global Administrator/);
  });

  it('recognizes a site that already has an app catalog', async () => {
    const ErrorMessage =
      'The list item could not be added or updated because duplicate values were found in the following field(s) in the list: [Site Collection Id].';
    expect(await run(digest, answer([{ ErrorInfo: { ErrorMessage } }]))).toMatchObject({
      success: false,
      message: ErrorMessage,
      alreadyAdded: true,
    });
    const other = await run(digest, answer([{ ErrorInfo: { ErrorMessage: 'Cannot find the site' } }]));
    expect(other.alreadyAdded).toBe(false);
  });

  it('stops when the digest request is refused', async () => {
    const result = await run(answer({ 'odata.error': { message: { value: 'Denied' } } }, 403));
    expect(result).toEqual({ success: false, message: 'Denied', accessDenied: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not treat an unexpected answer as success', async () => {
    expect((await run(digest, answer([]))).success).toBe(false);
  });

  it('sends nothing when the tab has moved to another site', async () => {
    global.fetch = jest.fn();
    expect((await addAppCatalog(ADMIN, '<Request />')).success).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

it('recognizes a missing tenant app catalog, but not a missing site', () => {
  const nullObject = 'Cannot invoke method or retrieve property from null object. Object returned by the following call stack is null. ';
  expect(getErrorHint({ success: false, message: `${nullObject}"TenantAppCatalog\r\nRootWeb\r\nGetSiteByUrl"` })).toMatch(
    /tenant app catalog/
  );
  expect(getErrorHint({ success: false, message: `${nullObject}"GetSiteByUrl"` })).toBe('');
});

describe('site search', () => {
  it('tells names from addresses', () => {
    ['marketing', 'My site', 'R&D 2.0'].forEach((text) => expect(isSearchText(text)).toBe(true));
    ['', ' ', 'https', 'https:', `${ROOT}/sites/x`, 'contoso.sharepoint.com', '/sites/x'].forEach((text) =>
      expect(isSearchText(text)).toBe(false)
    );
  });

  it('builds a query that input can not break out of', () => {
    expect(buildSiteQuery('My si', ADMIN)).toBe(
      `contentclass:STS_Site AND Path:"${ROOT}" AND ((Title:My* AND Title:si*) OR Path:"${ROOT}/sites/Mysi*" OR Path:"${ROOT}/teams/Mysi*")`
    );
    expect(buildSiteQuery(`a"b' OR (`, ADMIN)).not.toMatch(/'|a"b/);
    expect(buildSiteQuery('a', ADMIN)).toBe('');
  });

  it('drops sites that can not be used, and duplicates', () => {
    const site = (url: string) => ({ title: 'T', url });
    expect(
      toSuggestions(
        [site(`${ROOT}/sites/x`), site(`${ROOT}/sites/X/`), site('https://contoso-my.sharepoint.com/personal/a')],
        ADMIN
      )
    ).toEqual([site(`${ROOT}/sites/x`)]);
  });

  it('reads the title and address from the search answer', async () => {
    const originalFetch = global.fetch;
    const Cells = [
      { Key: 'Title', Value: 'X' },
      { Key: 'Path', Value: `${ROOT}/sites/x` },
    ];
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ PrimaryQueryResult: { RelevantResults: { Table: { Rows: [{ Cells }] } } } }),
    }) as any;
    expect(await searchSites(window.location.hostname, 'q')).toEqual({ sites: [{ title: 'X', url: `${ROOT}/sites/x` }] });
    global.fetch = originalFetch;
  });
});
