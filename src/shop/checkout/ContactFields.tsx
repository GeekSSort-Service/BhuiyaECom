// Who the order is for: one "Full name" field (the forms guide: one name input, any alphabet, no pattern; name.ts splits it
// for the API), the mobile number (PhoneField with the country's rules) and the shopper's yes to SMS updates (kc_sms_ok),
// unticked unless they said yes before. Server-safe and uncontrolled, like AddressFields.
import { t } from "@/shop/i18n/t"
import { Checkbox } from "@/shop/ui/Checkbox"
import { Field } from "@/shop/ui/Field"
import { TextInput } from "@/shop/ui/TextInput"
import { PhoneField } from "./PhoneField"
import { fieldMax, type CheckoutValues, type FieldErrors, type PhoneRules } from "./types"

type Props = {
  idPrefix: string
  rules: PhoneRules
  defaults?: Partial<CheckoutValues>
  errors?: FieldErrors
}

export function ContactFields({ idPrefix, rules, defaults = {}, errors = {} }: Props) {
  return (
    <div className="grid gap-5">
      <Field id={`${idPrefix}-fullName`} label={t("checkout.name")} error={errors.fullName}>
        {(f) => (
          <TextInput {...f} required name="fullName" autoComplete="shipping name" enterKeyHint="next" maxLength={fieldMax.fullName} defaultValue={defaults.fullName} />
        )}
      </Field>
      <PhoneField
        id={`${idPrefix}-phone`}
        name="phone"
        rules={rules}
        required
        autoComplete="shipping tel-national"
        error={errors.phone}
        defaultValue={defaults.phone}
      />
      <Checkbox name="smsOk" label={t("checkout.sms")} hint={t("checkout.sms.hint")} defaultChecked={defaults.smsOk ?? false} className="-mt-2" />
    </div>
  )
}
