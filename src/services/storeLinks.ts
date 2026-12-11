/**
 * Links to SP Editor's store listings, so users can rate the extension in the
 * store of the browser they use.
 */

const CHROME_ID = 'ecblfcmjnbbgaojblcpmjoamegpbodhd';
const EDGE_ID = 'affnnhcbfmcbbdlcadgkdbfafigmjdkk';

export const CHROME_REVIEW_URL = `https://chromewebstore.google.com/detail/${CHROME_ID}/reviews`;
/** Edge Add-ons has no direct link to the review form; the rating is on the listing page. */
export const EDGE_REVIEW_URL = `https://microsoftedge.microsoft.com/addons/detail/${EDGE_ID}`;

/**
 * Review page of the store this copy was installed from. Unpacked builds have
 * another extension id, so they fall back to the browser in use.
 */
export function getStoreReviewUrl(): string {
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  if (id === EDGE_ID) return EDGE_REVIEW_URL;
  if (id === CHROME_ID) return CHROME_REVIEW_URL;
  return navigator.userAgent.includes('Edg/') ? EDGE_REVIEW_URL : CHROME_REVIEW_URL;
}
