// Papua New Guinea's address choices: the provinces to pick from (the capital district is one of them: it decides the delivery zone,
// see mapper.ts). Towns stay a text field: the list of places a parcel can go is the shop's to grow, not ours to guess.
import type { AddressChoices } from "./types"

export const PNG_PROVINCES = [
  "National Capital District", "Central", "Chimbu (Simbu)", "East New Britain", "East Sepik", "Eastern Highlands", "Enga", "Gulf", "Hela",
  "Jiwaka", "Madang", "Manus", "Milne Bay", "Morobe", "New Ireland", "Northern (Oro)", "Autonomous Region of Bougainville",
  "Southern Highlands", "West New Britain", "West Sepik (Sandaun)", "Western (Fly)", "Western Highlands",
] as const

export const pngAddressChoices = (): AddressChoices => ({ countryCode: "pg", provinces: PNG_PROVINCES.map((name) => ({ value: name, label: name })) })
