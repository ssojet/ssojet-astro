declare module 'virtual:@ssojet/astro/options' {
  import type { SSOJetIntegrationOptions } from './lib/types'

  const options: SSOJetIntegrationOptions
  export default options
}

declare module 'astro:env/server' {
  export const getSecret: (key: string) => string | undefined
}
