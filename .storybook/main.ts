import { defineMain } from '@storybook/nextjs-vite/node';

export default defineMain({
  "stories": [
    "../src/shop/**/*.stories.@(ts|tsx)"
  ],
  "addons": [
    "@storybook/addon-vitest",
    "@storybook/addon-a11y",
    "@storybook/addon-docs"
  ],
  "framework": "@storybook/nextjs-vite",
  "staticDirs": [
    "../public"
  ]
});