import { useEffect } from 'react';

// Single source of truth for the site's brand. Change the name here and it
// updates the header, footer, campaign pages, PDF reports, narrations and
// page titles. (index.html and the share-preview edge function carry their
// own copies because they are rendered outside the React app — keep them in sync.)
export const BRAND_NAME = 'Karasu Mertyapı';
export const BRAND_UPPER = 'KARASU MERTYAPI';
export const BRAND_FIRST = 'KARASU';
export const BRAND_SECOND = 'MERTYAPI';
export const BRAND_TAGLINE = 'Sakarya Arsa & Arazi';
export const BRAND_SLUG = 'karasu-mertyapi';

export const DEFAULT_TITLE = `${BRAND_NAME} | Karasu ve Kocaali Satılık Arsa & Arazi`;

// Sets the browser tab / search-result title for a page.
export function usePageTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND_NAME}` : DEFAULT_TITLE;
  }, [title]);
}
