import { placeInSquare } from "./entry"
import { fitInside } from "./pictureSize"

const LONGEST_SIDE = 1600

/**
 * Draws the photo again, smaller, as a JPEG. A phone photo becomes small enough to send, any format the browser can
 * open becomes one the server takes, and what the camera wrote into the file (such as where it was taken) is left
 * behind: only the picture itself is drawn.
 */
export async function shrink(file: File): Promise<Blob> {
  const photo = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error(`${file.name}: this browser cannot open that picture`)
  })
  const { width, height } = fitInside(photo.width, photo.height, LONGEST_SIDE)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const drawing = canvas.getContext("2d")
  if (!drawing) throw new Error("This browser cannot resize pictures")
  // see-through parts would turn black in a JPEG
  drawing.fillStyle = "white"
  drawing.fillRect(0, 0, width, height)
  drawing.drawImage(photo, 0, 0, width, height)
  photo.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved"))), "image/jpeg", 0.85),
  )
}

const SQUARE = 1200

/** A product photo on a white 1200 × 1200 square, whole and centred, as the till and the website show it. */
export async function squarePhoto(file: File): Promise<Blob> {
  const photo = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error(`${file.name}: this browser cannot open that picture`)
  })
  const canvas = document.createElement("canvas")
  canvas.width = SQUARE
  canvas.height = SQUARE
  const drawing = canvas.getContext("2d")
  if (!drawing) throw new Error("This browser cannot resize pictures")
  drawing.fillStyle = "white"
  drawing.fillRect(0, 0, SQUARE, SQUARE)
  const at = placeInSquare(photo.width, photo.height, SQUARE)
  drawing.drawImage(photo, at.x, at.y, at.w, at.h)
  photo.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved"))), "image/jpeg", 0.85),
  )
}

/** An e-mail shows a logo at most 240 wide: twice that is sharp on any screen. */
const LOGO_SIDE = 480

/** A logo made small, as a PNG so that its see-through parts stay see-through. */
export async function logoPicture(file: File): Promise<Blob> {
  const photo = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error(`${file.name}: this browser cannot open that picture`)
  })
  const { width, height } = fitInside(photo.width, photo.height, LOGO_SIDE)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const drawing = canvas.getContext("2d")
  if (!drawing) throw new Error("This browser cannot resize pictures")
  drawing.drawImage(photo, 0, 0, width, height)
  photo.close()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved"))), "image/png"))
}
