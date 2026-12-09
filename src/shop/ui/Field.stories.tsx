import preview from "../../../.storybook/preview"
import { Field } from "./Field"
import { TextInput } from "./TextInput"

const meta = preview.meta({
  title: "UI/Field",
  component: Field,
  // `children` is required by the type; the render below supplies the real control
  args: { label: "Phone number", hint: "We call this number before we deliver.", children: () => null },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} inputMode="tel" autoComplete="tel-national" />}</Field>,
})

export const Default = meta.story()
export const Required = meta.story({ args: { required: true } })
export const Optional = meta.story({ args: { label: "Landmark", hint: "Something near your door.", optional: true } })
/** The error box always exists and is read out politely; icon plus words, never colour alone. */
export const WithError = meta.story({ args: { required: true, error: "Enter a phone number with 8 digits" } })
