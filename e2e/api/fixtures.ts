// Everything that is specific to one country lives here, so the Papua New Guinea conversion (docs/png-conversion-plan.md)
// changes this one file and the tests that assert the rules stay as they are.
// Today the server still answers for Bangladesh.
export const SHOP = {
  regionId: "reg_bd",
  currency: "bdt",
  shippingOptionId: "so_inside_dhaka",
  deliveryPaisa: 6_000,
  /** A phone number the server accepts, and one it must refuse. */
  goodPhone: "01712345678",
  badPhone: "12345",
  address: { first_name: "Api", last_name: "Test", phone: "01712345678", address_1: "House 1, Road 1", city: "Dhaka City" },
}
