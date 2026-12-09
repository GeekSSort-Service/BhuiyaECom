// A product's photos, shared by the product page and the "new product" panel: drop them or tap to choose, the first is
// the main one. Each is fitted into a white square first, so a phone photo can be used as it is.
import { useState, type ChangeEvent, type DragEvent } from "react"
import { upload } from "../api"
import { squarePhoto } from "../logic/pictures"
import { FieldError, type Action } from "../ui"
import { words } from "../lang"
import { toast } from "./ui/kit"

const t = words("products")

/** Photos a product can have. */
export const MOST_PHOTOS = 8

export type Picture = { path: string; url: string }

/** The photos: drop them on the area or tap it to choose; the first is the main one. */
export function Photos({ pictures, setPictures, of }: { pictures: Picture[]; setPictures: (change: (now: Picture[]) => Picture[]) => void; of: Action }) {
  const [over, setOver] = useState(false)
  const take = (files: File[]) => {
    const photos = files.filter((file) => file.type.startsWith("image/"))
    const room = MOST_PHOTOS - pictures.length
    if (photos.length > room) toast(t("Up to {n} photos: the rest were left out.", { n: MOST_PHOTOS }), true)
    const sending = photos.slice(0, Math.max(room, 0))
    if (sending.length === 0) return
    void of.run(async () => {
      for (const file of sending) {
        const sent = await upload(await squarePhoto(file))
        setPictures((now) => (now.length < MOST_PHOTOS ? [...now, sent] : now))
      }
    })
  }
  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ""
    take(files)
  }
  const dropped = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    take([...event.dataTransfer.files])
  }
  const full = pictures.length >= MOST_PHOTOS
  return (
    <fieldset>
      <legend>{t("Photos (the first is the main one)")}</legend>
      <div
        className={over ? "photo-drop over" : "photo-drop"}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={dropped}
      >
        <div className="photos">
          {pictures.map((picture, n) => (
            <figure key={picture.path}>
              <img src={picture.url} alt="" />
              {n > 0 && (
                <button type="button" className="quiet" onClick={() => setPictures((now) => [picture, ...now.filter((p) => p !== picture)])}>
                  {t("Make main")}
                </button>
              )}
              <button type="button" className="quiet" onClick={() => setPictures((now) => now.filter((p) => p !== picture))}>
                {t("Remove")}
              </button>
            </figure>
          ))}
          {!full && (
            <label className="photo-add">
              <input type="file" accept="image/*" multiple className="sr-only" aria-label={t("Add photos")} onChange={chosen} {...of.box("images")} />
              <span>{t("Add photos")}</span>
              <span className="soft">{t("or drop them here (up to {n})", { n: MOST_PHOTOS })}</span>
            </label>
          )}
        </div>
      </div>
      <FieldError of={of} name="images" />
    </fieldset>
  )
}
