import { kinds, type EntityKind } from './researchGraph'

export const widgets = {
  graph: 'Research graph',
  radar: 'Model comparison',
  history: 'Revision history',
  agents: 'Agent scientists',
  activity: 'Workflow activity',
  schedules: 'Research schedules',
  runs: 'Run ledger',
}
export type Kind = keyof typeof widgets
export type Panel = {
  kind: Kind
  title: string
  filter: string
  wide: boolean
  focus?: EntityKind
  product?: string
  targets?: Record<string, number>
  limit: number
}
export type Screen = { name: string; panels: Panel[] }
export type Dashboard = { version: 1; screens: Screen[]; active: number }

export function panel(kind: Kind): Panel {
  return { kind, title: widgets[kind], filter: '', wide: kind === 'radar' || kind === 'graph', limit: 8 }
}
export const initial: Dashboard = {
  version: 1, active: 0, screens: [
    { name: 'Progress', panels: [panel('radar'), panel('history'), panel('agents')] },
    { name: 'Research graph', panels: [panel('graph')] },
    { name: 'Operations', panels: [panel('activity'), panel('schedules'), panel('agents'), panel('runs')] },
  ],
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(k => !keys.includes(k))) throw Error('Unexpected fields')
  return value as Record<string, unknown>
}
function label(value: unknown, empty = false) {
  if (typeof value !== 'string' || value.length > 100 || (!empty && !value.trim())) throw Error('Invalid text')
  return value
}
export function parseScreen(value: unknown): Screen {
  const { name, panels } = object(value, ['name', 'panels'])
  if (!Array.isArray(panels) || panels.length < 1 || panels.length > 12) throw Error('Expected 1–12 panels')
  return {
    name: label(name),
    panels: panels.map(raw => {
      const { kind, title, filter, wide, limit, targets, focus, product } = object(raw, ['kind', 'title', 'filter', 'wide', 'limit', 'targets', 'focus', 'product'])
      if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(widgets, kind)
        || typeof wide !== 'boolean' || typeof limit !== 'number' || !Number.isInteger(limit)
        || limit < 1 || limit > 50) throw Error('Invalid panel')
      if (focus !== undefined && (kind !== 'graph' || !kinds.some(k => k === focus))) throw Error('Unknown entity type')
      if (product !== undefined && (kind !== 'graph' || !label(product))) throw Error('Invalid grouping')
      if (targets !== undefined) {
        if (kind !== 'radar' || !targets || typeof targets !== 'object' || Array.isArray(targets)
          || Object.keys(targets).length > 100 || Object.entries(targets).some(([k, v]) =>
            !/^(?:[a-z0-9]{1,100}|[a-z][a-z0-9_-]{0,31}(?:\.[a-z][a-z0-9_-]{0,31}){0,3})$/.test(k) || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100)) {
          throw Error('Invalid benchmark targets')
        }
      }
      return { ...(focus ? { focus: focus as EntityKind } : {}), ...(product ? { product: product as string } : {}),
        ...(targets ? { targets: targets as Record<string, number> } : {}), kind: kind as Kind, title: label(title), filter: label(filter, true), wide, limit }
    }),
  }
}
export function parseDashboard(value: unknown): Dashboard {
  const { version, screens, active } = object(value, ['version', 'screens', 'active'])
  if (version !== 1 || !Array.isArray(screens) || !screens.length || screens.length > 20
    || typeof active !== 'number' || !Number.isInteger(active) || active < 0 || active >= screens.length) throw Error('Invalid dashboard')
  return { version, screens: screens.map(parseScreen), active }
}
export function replaceScreen(board: Dashboard, screen: Screen): Dashboard {
  return parseDashboard({ ...board, screens: board.screens.map((s, i) => i === board.active ? screen : s) })
}

export const instructions = [
  'Edit one Hanzo Science screen. Return only JSON matching {name:string, panels:Array<{kind:string,title:string,filter:string,wide:boolean,limit:number}>}.',
  'Use 1 to 12 panels. Valid kinds: ' + Object.keys(widgets).join(', ') + '.',
  'Use nonempty names and titles. Each string at most 100 characters. Use wide for full width.',
  'Filter is one case-insensitive literal substring, empty for all. Use system, agent ID or benchmark for run panels, queue or status for activity, schedule ID for schedules.',
  'Graph panels may set focus to one of ' + kinds.join(', ') + '. Set product only on explicit request to group all loaded projects under a view-only product label.',
  'Radar panels may also have targets, an object mapping hierarchical dimension slugs such as science.physics or normalized benchmark IDs to numeric percentages 0–100. Preserve these unless asked.',
  'Use integer limit 1–50 for list rows. Radar uses all matching runs. No other keys, actions, URLs, tools or code.',
].join(' ')
