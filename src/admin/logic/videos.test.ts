import { describe, expect, it } from "vitest"
import { MOST_VIDEO_BYTES, videoProblem } from "./videos"

const file = (name: string, type: string, size: number) => ({ name, type, size })

describe("which videos can be added to a product", () => {
  it("takes mp4, mov and webm up to 50 MB", () => {
    expect(MOST_VIDEO_BYTES).toBe(50 * 1024 * 1024)
    expect(videoProblem(file("a.mp4", "video/mp4", 1_000))).toBeNull()
    expect(videoProblem(file("a.mov", "video/quicktime", 1_000))).toBeNull()
    expect(videoProblem(file("a.webm", "video/webm", MOST_VIDEO_BYTES))).toBeNull()
  })

  it("goes by the ending when the phone gives no type", () => {
    expect(videoProblem(file("Reel.MP4", "", 1_000))).toBeNull()
    expect(videoProblem(file("clip.mov", "", 1_000))).toBeNull()
  })

  it("says what is wrong: too big, or not a video the shop can play", () => {
    expect(videoProblem(file("a.mp4", "video/mp4", MOST_VIDEO_BYTES + 1))).toBe("big")
    expect(videoProblem(file("a.avi", "video/x-msvideo", 1_000))).toBe("kind")
    expect(videoProblem(file("a.jpg", "image/jpeg", 1_000))).toBe("kind")
    expect(videoProblem(file("a", "", 1_000))).toBe("kind")
    expect(videoProblem(file("a.mp4", "video/mp4", 0))).toBe("kind")
  })
})
