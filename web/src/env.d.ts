export interface HanzoOssRuntimeConfig {
  mode?: 'auto' | 'local' | 'cloud'
  apiHost?: string
  iamHost?: string
  siteHost?: string
  clientId?: string
  hanzodHost?: string
  engineHost?: string
}

declare global {
  interface Window {
    __HANZO_OSS_CONFIG__?: HanzoOssRuntimeConfig
  }
}

export {}
