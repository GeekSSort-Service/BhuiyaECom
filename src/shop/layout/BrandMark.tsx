// The shop's mark: a grocery bag with a fresh leaf (docs/storefront-design.md, "Brand"). Decorative: the name beside it is the
// text a screen reader reads. Colours come from the stylesheet classes, so the header and footer can tint it differently.
export function BrandMark() {
  return (
    <svg className="brand-mark" aria-hidden="true" focusable="false" viewBox="0 0 40 40" width="40" height="40">
      <rect className="brand-mark-tile" width="40" height="40" rx="12" />
      <path className="brand-mark-leaf" d="M20 15.5c-.4-5 2.6-8.6 8.5-9.5.2 5.6-3 9.1-8.5 9.5Z" />
      <path className="brand-mark-bag" d="M9.5 15.5h21l-1.7 14.4a2.8 2.8 0 0 1-2.8 2.5H14a2.8 2.8 0 0 1-2.8-2.5Z" />
      <path className="brand-mark-smile" d="M15.5 20a4.5 4.5 0 0 0 9 0" fill="none" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
