// Settings from the environment, read once. Secrets live in .env (never committed); see .env.example.

function need(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`)
  return value
}

export const env = {
  get databaseUrl() {
    return need("DATABASE_URL")
  },
  get redisUrl() {
    return need("REDIS_URL")
  },
}
