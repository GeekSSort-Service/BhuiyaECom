// Pieces the Banners and Popups screens share: on/off, where it stands now, a picture, start and stop.

import { ImagePlus, X } from "lucide-react"
import { useRef, useState, type ChangeEvent } from "react"
import { upload, type Schemas } from "../../api"
import { when, words } from "../../lang"
import { cn } from "../../lib/utils"
import { shrink } from "../../logic/pictures"
import { Field, FieldError, type Action } from "../../ui"
import { Badge } from "./kit"

const t = words("website")

export type Showing = Schemas["ShowingState"]
export type Picture = { path: string; url: string }

/** The three counts at the top: live, scheduled, and off or ended together. */
export type Group = "live" | "scheduled" | "off"
export const groupOf = (state: Showing): Group => (state === "ended" ? "off" : state)

const STATE: Record<Showing, [string, "good" | "warn" | "plain" | "bad"]> = {
  live: ["Live", "good"],
  scheduled: ["Scheduled", "warn"],
  ended: ["Ended", "plain"],
  off: ["Off", "plain"],
}

export const StateBadge = ({ state }: { state: Showing }) => <Badge tone={STATE[state][1]}>{t(STATE[state][0])}</Badge>

/** An on/off switch that says what it does. */
export function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      // the button itself is the whole touch area (44px on a touch screen, from `.tap`); the track is drawn inside it
      className="tap inline-flex! flex-none items-center justify-center border-0! bg-transparent! p-0! text-inherit"
    >
      <span className={cn("relative block h-[24px] w-[42px] rounded-full transition-colors", on ? "bg-(--acc-btn)" : "bg-(--bd2)")}>
        <span className={cn("absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all", on && "left-[21px]")} />
      </span>
    </button>
  )
}

/** "from 1 Dec 2026, 10:00 · until 5 Dec 2026, 22:00" or "no end date". */
const shown = (at: string) => when(at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })

export function datesLine(starts: string | null | undefined, ends: string | null | undefined) {
  const from = starts ? t("from {date}", { date: shown(starts) }) : ""
  const until = ends ? t("until {date}", { date: shown(ends) }) : t("no end date")
  return [from, until].filter(Boolean).join(" · ")
}

/** One picture: upload, see it, take it away. `ratio` is width / height of the place. */
export function PicturePicker({ label, hint, picture, ratio, onChange, onError }: { label: string; hint?: string; picture: Picture | null; ratio: number; onChange: (picture: Picture | null) => void; onError: (message: string) => void }) {
  const box = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const chosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setBusy(true)
    try {
      onChange(await upload(await shrink(file)))
    } catch (problem) {
      onError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="field">
      <span>{label}</span>
      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          aria-busy={busy || undefined}
          onClick={() => box.current?.click()}
          className="quiet relative! grid! w-full max-w-[360px] place-items-center overflow-hidden rounded-[12px]! border-dashed! p-0!"
          style={{ aspectRatio: String(Math.max(0.5, Math.min(ratio, 6))) }}
          aria-label={picture ? t("Change the {what}", { what: label.toLowerCase() }) : t("Choose the {what}", { what: label.toLowerCase() })}
        >
          {picture ? <img src={picture.url} alt="" className="h-full w-full object-cover" /> : (
            <span className="flex flex-col items-center gap-1 text-[13px] text-(--tx3)">
              <ImagePlus size={22} aria-hidden />
              {busy ? t("Sending…") : t("Choose a picture")}
            </span>
          )}
        </button>
        {picture && (
          <button type="button" className="quiet" onClick={() => onChange(null)}>
            <X size={15} aria-hidden /> {t("Remove")}
          </button>
        )}
      </div>
      {hint && <p className="soft mt-1 mb-0">{hint}</p>}
      <input ref={box} type="file" accept="image/*" hidden onChange={chosen} />
    </div>
  )
}

/** Start and stop, as Dhaka time. */
/** `of`: the form's action, so a refused date is shown under its box (`starts_at`, `ends_at`). */
export function DateFields({ starts, ends, onStarts, onEnds, of }: { starts: string; ends: string; onStarts: (v: string) => void; onEnds: (v: string) => void; of?: Action }) {
  return (
    <div className="fields">
      <Field label={t("Start showing on (Dhaka time)")}>
        <input type="datetime-local" value={starts} onChange={(e) => onStarts(e.target.value)} {...of?.box("starts_at")} />
        {of && <FieldError of={of} name="starts_at" />}
      </Field>
      <Field label={t("Stop showing on")}>
        <input type="datetime-local" value={ends} min={starts || undefined} onChange={(e) => onEnds(e.target.value)} {...of?.box("ends_at")} />
        {of && <FieldError of={of} name="ends_at" />}
      </Field>
    </div>
  )
}

/** The stop must come after the start. */
export const datesOk = (starts: string, ends: string) => !starts || !ends || ends > starts
