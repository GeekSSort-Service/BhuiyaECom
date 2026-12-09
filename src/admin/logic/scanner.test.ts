import { describe, expect, it } from "vitest"
import { cameraCanScan, scanBoxIn, scanTarget, splitCodes, submitsOnScan, entersOnScan } from "./scanner"

describe("a serial scanner's bytes", () => {
  it("become a code at each Enter, whichever kind", () => {
    expect(splitCodes("", "8901234567890\r\n")).toEqual({ codes: ["8901234567890"], rest: "" })
    expect(splitCodes("", "111\r222\n333\r\n")).toEqual({ codes: ["111", "222", "333"], rest: "" })
  })

  it("wait when a code arrives in pieces", () => {
    const first = splitCodes("", "89012")
    expect(first).toEqual({ codes: [], rest: "89012" })
    expect(splitCodes(first.rest, "34567890\r")).toEqual({ codes: ["8901234567890"], rest: "" })
  })

  it("leave out blanks", () => {
    expect(splitCodes("", "  \r\n\r\n ABC-1 \n")).toEqual({ codes: ["ABC-1"], rest: "" })
  })
})

// stand-ins for the page: node has no document
const box = (type: string, tagName = "INPUT") => ({ tagName, type }) as unknown as HTMLInputElement
const page = (active: unknown, marked: unknown[]) =>
  ({ activeElement: active, querySelectorAll: () => marked }) as unknown as Pick<Document, "activeElement" | "querySelectorAll">

describe("where a scan goes", () => {
  const marked = () => ({ ...box("search"), dataset: { scan: "true" } }) as unknown as HTMLInputElement

  it("into the scan box with the cursor", () => {
    const typing = marked()
    expect(scanTarget(page(typing, [typing, marked()]))).toBe(typing)
  })

  it("into the page's scan box even while an ordinary box has the cursor: a cost box saves what lands in it", () => {
    const search = marked()
    expect(scanTarget(page(box("text"), [search]))).toBe(search)
  })

  it("into the box with the cursor on a page with no scan box, such as a product's barcode field", () => {
    const field = box("text")
    expect(scanTarget(page(field, []))).toBe(field)
  })

  it("else into the last marked scan box (an open panel's)", () => {
    const list = box("search")
    const panel = box("text")
    expect(scanTarget(page(box("", "BUTTON"), [list, panel]))).toBe(panel)
    expect(scanTarget(page(box("number"), [list]))).toBe(list)
  })

  it("nowhere when the page has none", () => {
    expect(scanTarget(page(null, []))).toBeNull()
  })
})

describe("the camera's Scan button", () => {
  const phone = (matches: boolean) => () => ({ matches })
  const camera = { mediaDevices: { getUserMedia: () => null } }
  class BarcodeDetector {}

  it("shows on a touch phone with the barcode reader and a camera", () => {
    expect(cameraCanScan({ BarcodeDetector, navigator: camera, matchMedia: phone(true) })).toBe(true)
  })

  it("hides where any of them is missing", () => {
    expect(cameraCanScan({ navigator: camera, matchMedia: phone(true) })).toBe(false)
    // plain http: no camera
    expect(cameraCanScan({ BarcodeDetector, navigator: {}, matchMedia: phone(true) })).toBe(false)
    // a computer with a mouse
    expect(cameraCanScan({ BarcodeDetector, navigator: camera, matchMedia: phone(false) })).toBe(false)
  })

  it("fills the last scan box of the open panel or page", () => {
    const first = box("search")
    const last = box("text")
    expect(scanBoxIn({ querySelectorAll: () => [first, last] } as unknown as ParentNode)).toBe(last)
    expect(scanBoxIn({ querySelectorAll: () => [] } as unknown as ParentNode)).toBeNull()
  })

  it("on the page itself, leaves an open panel's box to the panel's own button", () => {
    const onPage = { ...box("search"), closest: () => null }
    const inPanel = { ...box("text"), closest: () => ({}) }
    const root = { querySelectorAll: () => [onPage, inPanel] } as unknown as ParentNode
    expect(scanBoxIn(root, true)).toBe(onPage)
    expect(scanBoxIn(root)).toBe(inPanel)
  })
})

describe("a scan while a product is being added", () => {
  const marked = (name: string, kind: string) => ({ ...box("text"), name, dataset: { scan: kind } }) as unknown as HTMLInputElement

  it("goes to the product's barcode box, wherever the cursor is", () => {
    const price = box("text")
    const till = marked("till", "true")
    const barcode = marked("barcode", "product")
    expect(scanTarget(page(price, [till, barcode]))).toBe(barcode)
  })

  it("is not saved by itself: only other scan boxes are submitted", () => {
    expect(submitsOnScan(marked("barcode", "product"))).toBe(false)
    expect(submitsOnScan(marked("till", "true"))).toBe(true)
  })
})

describe("a scan while a delivery is being typed in", () => {
  const marked = (kind: string) => ({ ...box("search"), dataset: { scan: kind } }) as unknown as HTMLInputElement

  it("goes to the product search, wherever the cursor is, and saves nothing", () => {
    const quantity = box("text")
    const search = marked("items")
    expect(scanTarget(page(quantity, [search]))).toBe(search)
    expect(submitsOnScan(search)).toBe(false)
  })

  it("goes to the new product's barcode while that panel is open over it", () => {
    const barcode = marked("product")
    expect(scanTarget(page(null, [barcode, marked("items")]))).toBe(barcode)
  })
})

describe("an ordinary box that happens to have the cursor", () => {
  const marked = (kind: string) => ({ ...box("text"), dataset: { scan: kind } }) as unknown as HTMLInputElement

  it("is never entered by a scan, so no form is saved by one", () => {
    const plain = { ...box("text"), dataset: {} } as unknown as HTMLInputElement
    expect(entersOnScan(plain)).toBe(false)
    expect(submitsOnScan(plain)).toBe(false)
  })

  it("while a scan box is entered", () => {
    expect(entersOnScan(marked("true"))).toBe(true)
    expect(entersOnScan(marked("items"))).toBe(true)
    expect(entersOnScan(marked("product"))).toBe(true)
  })
})
