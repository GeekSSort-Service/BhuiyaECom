// Gallery entries for the form basics (src/shop/ui): fields, choices, stars and disclosures, every state side by side, plus the
// three sheets (opened by buttons: the live part is in sheet-demo.tsx). Registered in sections.tsx.
import type { ReactNode } from "react"
import { Checkbox } from "@/shop/ui/Checkbox"
import { Disclosure } from "@/shop/ui/Disclosure"
import { Field } from "@/shop/ui/Field"
import { RadioGroup } from "@/shop/ui/RadioGroup"
import { RatingInput, RatingStars } from "@/shop/ui/Rating"
import { Select } from "@/shop/ui/Select"
import { Textarea } from "@/shop/ui/Textarea"
import { TextInput } from "@/shop/ui/TextInput"
import { Group, Sample } from "./basics-actions"
import { SheetDemo } from "./sheet-demo"
import type { GallerySection } from "./sections"

const Grid = ({ children }: { children: ReactNode }) => <div className="grid w-full max-w-4xl gap-x-8 gap-y-6 md:grid-cols-2">{children}</div>

const areas = (
  <>
    <option value="">Choose an area</option>
    <option value="a">Sample area A</option>
    <option value="b">Sample area B</option>
  </>
)

const delivery = [
  { value: "standard", label: "Standard delivery", hint: "Sample: tomorrow, any time of day" },
  { value: "slot", label: "Choose a time", hint: "Sample: pick a two-hour window" },
  { value: "pickup", label: "Pick up at the shop", hint: "Not offered yet", disabled: true },
]

export const formSections: GallerySection[] = [
  {
    id: "form-fields",
    title: "Form fields",
    note: "Label, hint, error (icon + words, read out), then the control. Required is a tag; optional is said in the label. 16 px text, 44 px tall.",
    render: () => (
      <>
        <Group title="Text inputs">
          <Grid>
            <Field label="Full name">{(f) => <TextInput {...f} name="g-name" autoComplete="name" />}</Field>
            <Field label="Full name (filled)">{(f) => <TextInput {...f} name="g-name-2" defaultValue="Mere Kila" />}</Field>
            <Field label="Phone number" hint="We call this number before we deliver." required>
              {(f) => <TextInput {...f} type="tel" name="g-phone" inputMode="tel" autoComplete="tel" enterKeyHint="next" placeholder="Sample: 7000 0000" />}
            </Field>
            <Field label="Phone number" hint="We call this number before we deliver." error="Enter a phone number with 8 digits" required>
              {(f) => <TextInput {...f} type="tel" name="g-phone-2" inputMode="tel" defaultValue="7000" />}
            </Field>
            <Field label="Landmark" optional hint="Something near your door, so the rider finds it.">{(f) => <TextInput {...f} name="g-landmark" />}</Field>
            <Field label="Order number" hint="Read-only: shown, can be copied, not changed.">{(f) => <TextInput {...f} name="g-order" readOnly defaultValue="1042" />}</Field>
            <Field label="Email (disabled)">{(f) => <TextInput {...f} type="email" name="g-email" disabled defaultValue="sample@example.com" />}</Field>
          </Grid>
        </Group>
        <Group title="Textarea and select">
          <Grid>
            <Field label="Note for the rider" optional hint="Grows as you type.">{(f) => <Textarea {...f} name="g-note" placeholder="Sample: the blue gate" />}</Field>
            <Field label="Note for the rider" error="Keep the note under 200 characters">{(f) => <Textarea {...f} name="g-note-2" defaultValue={"A long sample note. ".repeat(6)} />}</Field>
            <Field label="Delivery area" required>{(f) => <Select {...f} name="g-area" defaultValue="">{areas}</Select>}</Field>
            <Field label="Delivery area" error="Choose a delivery area">{(f) => <Select {...f} name="g-area-2" defaultValue="">{areas}</Select>}</Field>
            <Field label="Delivery area (disabled)">{(f) => <Select {...f} name="g-area-3" disabled defaultValue="a">{areas}</Select>}</Field>
          </Grid>
        </Group>
      </>
    ),
  },
  {
    id: "choices",
    title: "Checkboxes and radio cards",
    note: "Real inputs with our own look; a tap anywhere on the row or card counts. Picked = shape + colour. Arrow keys move between radios.",
    render: () => (
      <>
        <Group title="Checkboxes">
          <div className="grid w-full max-w-xl gap-1">
            <Checkbox name="g-sms" label="Send me order updates by SMS" hint="Sample: one message when your order leaves the shop." />
            <Checkbox name="g-door" label="Leave it at the door" defaultChecked />
            <Checkbox name="g-terms" label="I agree to the delivery terms" required error="Tick this box to go on" />
            <Checkbox name="g-gift" label="Gift wrap (disabled)" disabled />
            <Checkbox name="g-gift-2" label="Paper bags (disabled, ticked)" disabled defaultChecked />
          </div>
        </Group>
        <Group title="Radio cards">
          <div className="grid w-full max-w-3xl gap-8">
            <RadioGroup legend="How do you want your order?" name="g-delivery" options={delivery} defaultValue="standard" />
            <RadioGroup legend="How do you want your order?" name="g-delivery-2" hint="Sample: the error state." error="Choose how you want your order" required options={delivery.slice(0, 2)} />
          </div>
        </Group>
      </>
    ),
  },
  {
    id: "sheets",
    title: "Sheets",
    note: "Native modal dialogs: Esc, the back gesture or a tap outside closes; focus goes back to the button; the page does not scroll behind; the content scrolls inside.",
    render: () => <SheetDemo />,
  },
  {
    id: "rating",
    title: "Rating",
    note: "Display: halves, said as one sentence (“4.5 out of 5 from 12 reviews”). Input: five real radios; arrows pick.",
    render: () => (
      <>
        <Group title="Display">
          <Sample caption="4.5 from 12"><RatingStars value={4.5} count={12} /></Sample>
          <Sample caption="3 from 1, small"><RatingStars value={3} count={1} size="sm" /></Sample>
          <Sample caption="5, no count"><RatingStars value={5} /></Sample>
          <Sample caption="2.5 from 240"><RatingStars value={2.5} count={240} /></Sample>
          <Sample caption="no reviews"><RatingStars value={0} count={0} /></Sample>
        </Group>
        <Group title="Input">
          <Sample caption="empty"><RatingInput legend="Your rating" name="g-rate" /></Sample>
          <Sample caption="4 picked"><RatingInput legend="Your rating" name="g-rate-2" defaultValue={4} /></Sample>
          <Sample caption="error"><RatingInput legend="Your rating" name="g-rate-3" required error="Choose a rating" /></Sample>
        </Group>
      </>
    ),
  },
  {
    id: "disclosure",
    title: "Disclosure",
    note: "Native details/summary: no script, find-in-page opens it. Closed and open.",
    render: () => (
      <div className="grid w-full max-w-2xl gap-2.5">
        <Disclosure summary="How do I pay?">Sample answer: cash on delivery. Pay the rider when your order arrives.</Disclosure>
        <Disclosure summary="Can I change my order after placing it?" defaultOpen>
          Sample answer: yes, until it is packed. Call the shop with your order number and we will change it for you.
        </Disclosure>
        <Disclosure summary="A longer question that wraps onto a second line on a phone, to see the chevron stay at the top">Sample answer.</Disclosure>
      </div>
    ),
  },
]
