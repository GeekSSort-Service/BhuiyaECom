// Everything that is specific to one country lives here, so the Papua New Guinea conversion (docs/png-conversion-plan.md)
// changes this one file and the tests that assert the rules stay as they are.
// The server answers for Papua New Guinea: kina, +675 numbers, the National Capital District as the inside delivery zone.
export const SHOP = {
  regionId: "reg_png",
  currency: "pgk",
  shippingOptionId: "so_inside_dhaka",
  /** A phone number the server accepts, and one it must refuse. */
  goodPhone: "+67571234567",
  badPhone: "12345",
  address: { first_name: "Api", last_name: "Test", phone: "+67571234567", address_1: "House 1, Road 1", city: "National Capital District" },
}
