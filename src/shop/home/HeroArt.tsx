// The brand panel's picture, drawn here so the first screen has food on it before the owner uploads any banner: a kraft
// grocery bag with greens, bread and a carrot, fruit in front, under a honey sun. Decorative only (the words beside it say
// everything). Colours follow the palette in docs/storefront-design.md: it sits on the espresso-to-burnt-orange panel.
export function HeroArt() {
  return (
    <svg className="hero-art" aria-hidden="true" focusable="false" viewBox="0 0 360 300" width="360" height="300">
      <circle cx="196" cy="150" r="128" fill="#FFF1E6" opacity=".08" />
      <circle cx="248" cy="92" r="62" fill="#FFBE3D" />
      <circle cx="248" cy="92" r="62" fill="#F7791F" opacity=".25" />
      <g fill="#FFF5DB" opacity=".9">
        <path d="M70 70l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
        <path d="M320 196l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
        <path d="M118 30l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" />
      </g>
      {/* greens behind the bag */}
      <path d="M148 150c-26-30-30-70-10-104 22 28 28 66 10 104Z" fill="#3E9B3A" />
      <path d="M150 148c-2-40 18-72 52-86 4 38-16 70-52 86Z" fill="#6CC04A" />
      <path d="M150 148c-2-40 18-72 52-86" fill="none" stroke="#2E7D32" strokeWidth="2.5" strokeLinecap="round" />
      {/* bread */}
      <g transform="rotate(-24 214 110)">
        <rect x="196" y="40" width="40" height="122" rx="20" fill="#E9A85C" />
        <path d="M206 64l20-10M206 88l20-10M206 112l20-10" stroke="#B26A26" strokeWidth="4" strokeLinecap="round" />
      </g>
      {/* carrot */}
      <path d="M262 156l26-84c3-9 15-7 15 2l-10 86Z" fill="#F7791F" />
      <path d="M285 92l10 3M280 110l10 3M276 128l9 3" stroke="#C2520B" strokeWidth="3" strokeLinecap="round" />
      <path d="M296 72c-6-14-2-26 4-32 4 12 2 22-4 32Zm2 0c6-12 16-18 26-18-4 12-14 18-26 18Z" fill="#6CC04A" />
      {/* bag: kraft paper with the shop's leaf and smile */}
      <path d="M104 150h176l-14 128a10 10 0 0 1-10 9H128a10 10 0 0 1-10-9Z" fill="#EBC48E" />
      <path d="M104 150h176l-2 18H106Z" fill="#D29A57" />
      <path d="M192 196c-1-12 6-21 20-23 .5 13-7 21-20 23Z" fill="#2E7D32" />
      <path d="M178 214a14 14 0 0 0 28 0" fill="none" stroke="#923B06" strokeWidth="5" strokeLinecap="round" />
      {/* fruit in front: an orange, a lemon and a green apple */}
      <circle cx="96" cy="258" r="34" fill="#FF8F2A" />
      <circle cx="84" cy="246" r="8" fill="#FFC27A" />
      <path d="M96 224c2-8 8-12 15-12-2 8-8 12-15 12Z" fill="#3E9B3A" />
      <ellipse cx="292" cy="266" rx="32" ry="24" fill="#FFD447" />
      <ellipse cx="282" cy="258" rx="8" ry="5" fill="#FFEA94" />
      <circle cx="148" cy="282" r="22" fill="#86C94F" />
      <path d="M148 260c0-6 3-10 8-12" stroke="#4E7F2E" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  )
}
