import { describe, expect, it } from 'vitest'
import {
  buildCodingRunPayload,
  buildDesktopDeepLink,
  detectFrameworkPreset,
  detectRepoStack,
  isDeployPath,
  isDevOpenPath,
  normalizeRepoSlug,
  parseDevOpen,
  parseGitRepositoryUrl,
} from './dev-open-link'

describe('dev-open-link', () => {
  it('normalizes GitHub slugs and parses /tree/<branch>/<subdir>', () => {
    expect(normalizeRepoSlug('https://github.com/hanzoai/app.git')).toBe('hanzoai/app')
    expect(parseGitRepositoryUrl('https://github.com/hanzoai/app/tree/main/pkg/app')).toEqual({
      repoSlug: 'hanzoai/app',
      branch: 'main',
      rootDirectory: 'pkg/app',
    })
  })

  it('parses /dev/open and /deploy query contracts', () => {
    expect(isDevOpenPath('/dev/open')).toBe(true)
    expect(isDeployPath('/deploy')).toBe(true)
    const req = parseDevOpen('/deploy', '?repository-url=https://github.com/hanzoai/app&env=API_KEY,ORG_ID&via=@z')
    expect(req).not.toBeNull()
    expect(req?.action).toBe('deploy')
    expect(req?.repoSlug).toBe('hanzoai/app')
    expect(req?.requiredEnv).toEqual(['API_KEY', 'ORG_ID'])
    expect(req?.via).toBe('z')
    expect(buildDesktopDeepLink(req!)).toContain('hanzo://dev/open?')
  })

  it('detects framework presets, repo stack, and builds coding payloads', () => {
    expect(detectFrameworkPreset(['go.mod', 'Dockerfile']).id).toBe('go')
    expect(detectRepoStack(['package.json', 'hanzo.yml'], 'TypeScript')).toEqual([
      'TypeScript',
      'Hanzo CI',
      'Node / TypeScript',
    ])
    const req = parseDevOpen('/dev/open', '?repo=hanzoai/app&action=ask')!
    const payload = buildCodingRunPayload(req, null, 'explain architecture', 'req-1')
    expect(payload.mode).toBe('plan')
    expect(payload.repo).toBe('github.com/hanzoai/app')
    expect(payload.requestId).toBe('req-1')
  })
})
