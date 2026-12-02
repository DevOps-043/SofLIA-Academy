import { validateProductionEnv } from './env.production'
import { resolveEnvConfig } from './env.resolve'
import { envSchema } from './env.schema'

export function validateEnv() {
  try {
    const parsed = envSchema.parse(process.env)
    const resolved = resolveEnvConfig(parsed)
    validateProductionEnv(parsed, resolved)
    return resolved
  } catch {
    process.exit(1)
  }
}
