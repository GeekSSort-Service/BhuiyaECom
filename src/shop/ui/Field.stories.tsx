import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Field } from "./Field"
import { Select } from "./Select"
import { Textarea } from "./Textarea"
import { TextInput } from "./TextInput"

const areas = (
  <>
    <option value="">Choose an area</option>
    <option value="a">Sample area A</option>
    <option value="b">Sample area B</option>
  </>
)

const meta = preview.meta({
  title: "UI/Field",
  component: Field,
  // `children` is required by the type; the render below supplies the real control
  args: { label: "Phone number", hint: "We call this number before we deliver.", children: () => null },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} inputMode="tel" autoComplete="tel-national" />}</Field>,
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
})

/** Label, hint, then the control; the label names the control. */
export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByLabelText("Phone number")
    await expect(input).toHaveAccessibleDescription("We call this number before we deliver.")
    await userEvent.type(input, "70000000")
    await expect(input).toHaveValue("70000000")
  },
})
export const Required = meta.story({
  args: { required: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeRequired()
  },
})
export const Optional = meta.story({ args: { label: "Landmark", hint: "Something near your door.", optional: true } })
/** The error box always exists and is read out politely; icon plus words, never colour alone. */
export const WithError = meta.story({
  args: { required: true, error: "Enter a phone number with 8 digits" },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} type="tel" inputMode="tel" defaultValue="7000" />}</Field>,
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox")
    await expect(input).toBeInvalid()
    await expect(input).toHaveAccessibleDescription(/Enter a phone number with 8 digits/)
  },
})
export const Filled = meta.story({
  args: { label: "Full name", hint: undefined },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} name="name" autoComplete="name" defaultValue="Mere Kila" />}</Field>,
})
export const ReadOnly = meta.story({
  args: { label: "Order number", hint: "Read-only: shown, can be copied, not changed." },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} readOnly defaultValue="1042" />}</Field>,
})
export const DisabledInput = meta.story({
  name: "Disabled input",
  args: { label: "Email (disabled)", hint: undefined },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <TextInput {...field} type="email" disabled defaultValue="sample@example.com" />}</Field>,
})
export const WithTextarea = meta.story({
  args: { label: "Note for the rider", hint: "Grows as you type.", optional: true },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <Textarea {...field} placeholder="Sample: the blue gate" />}</Field>,
})
export const TextareaWithError = meta.story({
  name: "Textarea with error",
  args: { label: "Note for the rider", hint: undefined, error: "Keep the note under 200 characters" },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <Textarea {...field} defaultValue={"A long sample note. ".repeat(6)} />}</Field>,
})
export const WithSelect = meta.story({
  args: { label: "Delivery area", hint: undefined, required: true },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <Select {...field} defaultValue="">{areas}</Select>}</Field>,
  play: async ({ canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "Delivery area" })
    await userEvent.selectOptions(select, "b")
    await expect(select).toHaveValue("b")
  },
})
export const SelectWithError = meta.story({
  name: "Select with error",
  args: { label: "Delivery area", hint: undefined, error: "Choose a delivery area" },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <Select {...field} defaultValue="">{areas}</Select>}</Field>,
})
export const DisabledSelect = meta.story({
  name: "Disabled select",
  args: { label: "Delivery area (disabled)", hint: undefined },
  render: ({ children: _ignored, ...args }) => <Field {...args}>{(field) => <Select {...field} disabled defaultValue="a">{areas}</Select>}</Field>,
})
