'use client'

import { createModRegistry, type AppMod } from '@hanzo/mod'
import { clusterStatusMod } from './cluster'

/** Registry of built-in App Mods mountable inside `@hanzo/app` at `/apps/<id>`. */
export const appModRegistry = createModRegistry([clusterStatusMod])

/** All built-in mountable App Mods. */
export const APP_MODS: readonly AppMod[] = appModRegistry.list()

/** Looks up a mountable App Mod by its `embed.mount` identifier. */
export const getMountedMod = (mountId: string): AppMod | undefined => appModRegistry.get(mountId)

export { clusterStatusMod } from './cluster'
