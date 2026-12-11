import {
  CalendarClock,
  Clapperboard,
  Code2,
  Compass,
  GraduationCap,
  Inbox,
  Library,
  Mail,
  MessageSquare,
  Palette,
  Plus,
  Shield,
  SlidersHorizontal,
  SquarePen,
  SquareTerminal,
  Workflow,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react'

// The one icon set of the shell's navigation: Hanzo Dev's glyphs (lucide), at Dev's
// stroke (2) and size (16 by default). A mode's `icon` marks its place; its `make`
// is the mark of its New row. Nothing else in the shell draws a place's icon.
const STROKE = 2
const SIZE = 16

const mark = (Glyph: LucideIcon) => (props: LucideProps) => <Glyph size={SIZE} strokeWidth={STROKE} {...props} />

const pair = (icon: LucideIcon, make: LucideIcon) => ({ icon: mark(icon), make: mark(make) })

export const MARKS = {
  chat: pair(MessageSquare, SquarePen),
  dev: pair(Code2, SquarePen),
  design: pair(Palette, Palette),
  flow: pair(Workflow, Plus),
  learn: pair(GraduationCap, Compass),
  inbox: pair(Inbox, SquarePen),
  mail: pair(Mail, SquarePen),
  cyber: pair(Shield, Plus),
  library: pair(Library, Plus),
  tabs: pair(SquareTerminal, Plus),
  studio: pair(Clapperboard, Clapperboard),
  scheduled: pair(CalendarClock, CalendarClock),
  customize: pair(SlidersHorizontal, SlidersHorizontal),
}

/** Back and Forward: Dev's chevrons, heavier than its glyphs. */
export const CHEVRON = 2.25
