// For tests that run in jsdom (put `// @vitest-environment jsdom` on the first line of the file): adds the matchers of
// Testing Library (toBeInTheDocument, ...) and cleans the page after every test.
import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

afterEach(() => cleanup())
