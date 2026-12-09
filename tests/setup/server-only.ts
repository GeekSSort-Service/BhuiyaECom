// `server-only` throws when it is imported from client code, which is what a bundler guards against. Under vitest there is
// no bundler and no client, so this empty module stands in for it (see vitest.config.ts).
export {}
