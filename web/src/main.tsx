import { installBenignErrorFilter, installChunkErrorRecovery, installDomMutationGuard } from '@hanzo/app/lib/resilience'
import '@hanzo/design/tokens/fonts.css'
import '@hanzo/design/tokens/colors.css'
import '@hanzo/design/tokens/typography.css'
import '@hanzo/design/tokens/spacing.css'
import '@hanzo/design/tokens/radius.css'
import '@hanzo/design/tokens/elevation.css'
import '@hanzo/design/tokens/motion.css'
import '@hanzo/design/tokens/z.css'
import '@hanzo/design/tokens/base.css'
import '@hanzo/ui/glass.css'
import '@hanzo/ui/styles/motion.css'
import '@hanzo/ui/styles/document.css'
import '@hanzo/i18n/rtl.css'
import './app.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { OssHost } from './host.tsx'

installDomMutationGuard()
installBenignErrorFilter()
installChunkErrorRecovery()

const root = document.querySelector('#root')
if (!root) throw new Error('root element missing')

createRoot(root as HTMLElement).render(
  <StrictMode>
    <OssHost />
  </StrictMode>,
)
