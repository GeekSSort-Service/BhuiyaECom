import "../src/app/(shop)/globals.css"
import { definePreview } from '@storybook/nextjs-vite'
import addonA11y from '@storybook/addon-a11y';
import addonDocs from '@storybook/addon-docs';

export default definePreview({
  addons: [addonA11y(), addonDocs()],
  parameters: {
    // the canvas follows the shop's own background tokens (globals.css): the page cream and the white card
    backgrounds: {
      options: {
        page: { name: "color-surface", value: "var(--color-surface)" },
        card: { name: "color-card", value: "var(--color-card)" },
      },
    },
    // a violation fails the story (the shop's bar: axe-clean)
    a11y: { test: "error" },
    controls: {
      matchers: {
       color: /(background|color)$/i,
       date: /Date$/i,
      },
    },
  },
  initialGlobals: { backgrounds: { value: "page" } },
});