// The brand panel's picture, drawn here so the first screen has food on it before the owner uploads any banner: a kraft
// grocery bag with greens, bread and a carrot, fruit in front. Decorative only (the words beside it say everything).
export function HeroArt() {
  return (
    <svg className="hero-art" aria-hidden="true" focusable="false" viewBox="0 0 360 300" width="360" height="300">
      <circle cx="196" cy="150" r="128" fill="#fff" opacity=".07" />
      <circle cx="248" cy="92" r="62" fill="#FFB627" />
      <g fill="#FFF3D6" opacity=".9">
        <path d="M70 70l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
        <path d="M320 196l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
        <path d="M118 30l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" />
      </g>
      {/* greens behind the bag */}
      <path d="M148 150c-26-30-30-70-10-104 22 28 28 66 10 104Z" fill="#2FA36B" />
      <path d="M150 148c-2-40 18-72 52-86 4 38-16 70-52 86Z" fill="#5CC08A" />
      <path d="M150 148c-2-40 18-72 52-86" fill="none" stroke="#2F8A57" strokeWidth="2.5" strokeLinecap="round" />
      {/* bread */}
      <g transform="rotate(-24 214 110)">
        <rect x="196" y="40" width="40" height="122" rx="20" fill="#E8A657" />
        <path d="M206 64l20-10M206 88l20-10M206 112l20-10" stroke="#B9732B" strokeWidth="4" strokeLinecap="round" />
      </g>
      {/* carrot */}
      <path d="M262 156l26-84c3-9 15-7 15 2l-10 86Z" fill="#F7882F" />
      <path d="M285 92l10 3M280 110l10 3M276 128l9 3" stroke="#D96A16" strokeWidth="3" strokeLinecap="round" />
      <path d="M296 72c-6-14-2-26 4-32 4 12 2 22-4 32Zm2 0c6-12 16-18 26-18-4 12-14 18-26 18Z" fill="#2FA36B" />
      {/* bag */}
      <path d="M104 150h176l-14 128a10 10 0 0 1-10 9H128a10 10 0 0 1-10-9Z" fill="#E2B577" />
      <path d="M104 150h176l-2 18H106Z" fill="#CC9450" />
      <path d="M192 196c-1-12 6-21 20-23 .5 13-7 21-20 23Z" fill="#0B7A45" />
      <path d="M178 214a14 14 0 0 0 28 0" fill="none" stroke="#064D2A" strokeWidth="5" strokeLinecap="round" />
      {/* fruit in front */}
      <circle cx="96" cy="258" r="34" fill="#FF9F1C" />
      <circle cx="84" cy="246" r="8" fill="#FFC56B" />
      <path d="M96 224c2-8 8-12 15-12-2 8-8 12-15 12Z" fill="#2FA36B" />
      <ellipse cx="292" cy="266" rx="32" ry="24" fill="#FFD43B" />
      <ellipse cx="282" cy="258" rx="8" ry="5" fill="#FFE98A" />
      <circle cx="148" cy="282" r="22" fill="#7BC74D" />
      <path d="M148 260c0-6 3-10 8-12" stroke="#4E7F2E" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  )
}
