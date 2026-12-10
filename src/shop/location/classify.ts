// Which delivery area a position on the map is in. Pure, and run in the browser only: no geocoder is asked and the
// coordinates are never sent or kept; only the answer (the two areas) is saved, by bag/DeliveryArea.
//
// Port Moresby = a box around the National Capital District: latitude 9.57 S to 9.33 S, longitude 147.07 E to 147.33 E (edges
// included). It is drawn by hand around the suburbs from Gerehu and 9 Mile to Taurama, not surveyed from the district border,
// so a few addresses just across the border can read as the city; the shopper can always correct it by hand.
// Papua New Guinea = a coarse outline (a box would take in Indonesian Papua, Australia's Torres Strait and the Solomons).
import type { DeliveryArea } from "@/shop/bag/area"

export type Position = { latitude: number; longitude: number; /** metres */ accuracy: number }
export type Place = DeliveryArea | "outside" | "inaccurate"

export const PORT_MORESBY = { south: -9.57, north: -9.33, west: 147.07, east: 147.33 } as const

/** A rougher fix than this (a computer placed by its internet address) cannot tell the city from the country around it. */
export const MAX_ACCURACY_M = 10_000

// [longitude, latitude], clockwise from the north end of the land border
const PNG: readonly (readonly [number, number])[] = [
  [141.0, -2.55], [142.5, -0.8], [146.0, -0.6], [150.5, -1.1], [155.0, -3.2], [159.8, -4.3], [159.6, -5.0], [156.0, -4.9],
  [156.1, -6.3], [155.9, -6.95], [155.2, -6.9], [154.7, -11.6], [153.0, -11.9], [150.5, -11.0], [147.0, -10.3], [143.4, -9.4],
  [142.0, -9.22], [141.0, -9.2], [141.0, -6.9], [140.84, -6.35], [141.0, -5.9],
]

// ray casting: a point is inside when a line drawn east from it crosses the outline an odd number of times
function inPapuaNewGuinea(longitude: number, latitude: number): boolean {
  let inside = false
  let [fromX, fromY] = PNG[PNG.length - 1]!
  for (const [x, y] of PNG) {
    if (y > latitude !== fromY > latitude && longitude < x + ((latitude - y) / (fromY - y)) * (fromX - x)) inside = !inside
    ;[fromX, fromY] = [x, y]
  }
  return inside
}

export function classifyPosition({ latitude, longitude, accuracy }: Position): Place {
  if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy > MAX_ACCURACY_M) return "inaccurate"
  const { south, north, west, east } = PORT_MORESBY
  if (latitude >= south && latitude <= north && longitude >= west && longitude <= east) return "pom"
  return inPapuaNewGuinea(longitude, latitude) ? "png" : "outside"
}
