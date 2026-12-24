export type SiteAddress = {
  /** The site collection address, or '' when the input can't be used */
  url: string;
  /** Why the input can't be used, '' when it is empty or fine */
  error: string;
};

export type SiteSuggestion = {
  title: string;
  url: string;
};

export type SiteSearchResult = {
  sites: SiteSuggestion[];
  error?: string;
};

export type AddAppCatalogResult = {
  success: boolean;
  message?: string;
  accessDenied?: boolean;
  /** The site already has an app catalog */
  alreadyAdded?: boolean;
};
