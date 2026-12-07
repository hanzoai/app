export interface HanzoOssRuntimeConfig {
  placement?: 'private' | 'sovereign' | 'hybrid' | 'cloud'
  apiHost?: string
  iamHost?: string
  siteHost?: string
  clientId?: string
}

declare global {
  interface Window {
    __HANZO_OSS_CONFIG__?: HanzoOssRuntimeConfig
  }
}

export {}
