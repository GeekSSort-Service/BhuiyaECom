// Where to deliver, the way addresses work in Papua New Guinea (D6, png plan C3): a house, lot, street or village, a suburb or
// area, a town or district and a province, plus a landmark for the rider. No postcode (nobody uses one). Each field carries its
// `shipping ...` autofill token (the address-form guide); the country goes along hidden. Towns are a list when the shop gives
// one, else typed. Required is the common case here, so the rare optional fields say "(optional)" (Field's rule).
// Server-safe and uncontrolled: the form reads the values by name (values.ts); reused later by the account address book.
// `foldNote` (the checkout popup) puts the optional note in a closed <details>: it is still sent with the form, and it opens
// by itself when it holds something or has an error.
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Disclosure } from "@/shop/ui/Disclosure"
import { Field } from "@/shop/ui/Field"
import { Select } from "@/shop/ui/Select"
import { Textarea } from "@/shop/ui/Textarea"
import { TextInput } from "@/shop/ui/TextInput"
import { fieldMax, type AddressChoices, type CheckoutValues, type Choice, type FieldErrors } from "./types"

type Props = {
  /** Makes the ids ("<prefix>-address1") an error summary links to; unique per form. */
  idPrefix: string
  choices: AddressChoices
  defaults?: Partial<CheckoutValues>
  errors?: FieldErrors
  /** The note starts folded away (the checkout popup). */
  foldNote?: boolean
  className?: string
}

const options = (prompt: string, list: Choice[]) => (
  <>
    <option value="">{prompt}</option>
    {list.map((c) => (
      <option key={c.value} value={c.value}>
        {c.label}
      </option>
    ))}
  </>
)

export function AddressFields({ idPrefix, choices, defaults = {}, errors = {}, foldNote, className }: Props) {
  const id = (name: string) => `${idPrefix}-${name}`
  const note = (
    <Field id={id("note")} label={t("checkout.note")} optional hint={t("checkout.note.hint")} error={errors.note} className="@lg:col-span-2">
      {(f) => <Textarea {...f} name="note" rows={2} maxLength={fieldMax.note} defaultValue={defaults.note} />}
    </Field>
  )
  return (
    <div className={cn("@container", className)}>
      <div className="grid gap-5 @lg:grid-cols-2">
        <input type="hidden" name="countryCode" value={choices.countryCode} />
        <Field id={id("address1")} label={t("checkout.address1")} error={errors.address1} className="@lg:col-span-2">
          {(f) => (
            <TextInput {...f} required name="address1" autoComplete="shipping address-line1" enterKeyHint="next" maxLength={fieldMax.address1} defaultValue={defaults.address1} />
          )}
        </Field>
        <Field id={id("area")} label={t("checkout.area")} optional error={errors.area}>
          {(f) => <TextInput {...f} name="area" autoComplete="shipping address-line2" enterKeyHint="next" maxLength={fieldMax.area} defaultValue={defaults.area} />}
        </Field>
        <Field id={id("city")} label={t("checkout.city")} error={errors.city}>
          {(f) =>
            choices.cities?.length ? (
              <Select {...f} required name="city" autoComplete="shipping address-level2" defaultValue={defaults.city ?? ""}>
                {options(t("checkout.city.choose"), choices.cities)}
              </Select>
            ) : (
              <TextInput {...f} required name="city" autoComplete="shipping address-level2" enterKeyHint="next" maxLength={fieldMax.city} defaultValue={defaults.city} />
            )
          }
        </Field>
        {choices.provinces.length ? (
          <Field id={id("province")} label={t("checkout.province")} error={errors.province} className="@lg:col-span-2 @lg:max-w-[calc(50%-0.625rem)]">
            {(f) => (
              <Select {...f} required name="province" autoComplete="shipping address-level1" defaultValue={defaults.province ?? ""}>
                {options(t("checkout.province.choose"), choices.provinces)}
              </Select>
            )}
          </Field>
        ) : null}
        {foldNote ? (
          <Disclosure summary={t("checkout.note.toggle")} defaultOpen={Boolean(defaults.note || errors.note)} className="shadow-none @lg:col-span-2">
            <div className="-ms-10">{note}</div>
          </Disclosure>
        ) : (
          note
        )}
      </div>
    </div>
  )
}
