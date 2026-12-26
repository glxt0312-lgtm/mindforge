import { memo } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import {
  ArrowLeftRight, BadgeCheck, BookMarked, ChevronDown, ChevronRight, CircleAlert, CircleDashed,
  FileText, Layers3, Lightbulb, Network, NotebookPen, Zap,
} from 'lucide-react'
import { examModes, nodeTypes, statusColors, statuses, verificationLabels, type GraphNode } from '../types'

const icons = {
  skill: BookMarked, domain: Layers3, topic: Network,
  paper: FileText, concept: Lightbulb, note: NotebookPen,
}

const marks = {
  verified: <BadgeCheck size={16} className="text-emerald-600" />,
  partial: <CircleDashed size={15} className="text-amber-600" />,
  gap: <CircleAlert size={15} className="text-rose-600" />,
}

const modeIcons = { blitz: Zap, feynman: Lightbulb, cross_node: ArrowLeftRight }
const badgeColors = {
  verified: 'bg-emerald-100 text-emerald-700',
  partial: 'bg-yellow-100 text-yellow-800',
  gap: 'bg-red-100 text-red-700',
}

function ModeBadges({ item }: { item: GraphNode }) {
  if (item.node_type !== 'skill' && item.node_type !== 'topic') return null
  return (Object.keys(modeIcons) as (keyof typeof modeIcons)[]).map(mode => {
    const result = item.mode_verifications?.[mode]
    if (!result) return null
    const ModeIcon = modeIcons[mode]
    const label = `${mode === 'cross_node' ? 'Cross-Node' : examModes[mode]}: ${Math.round(result.score * 100)}%`
    return (
      <span key={mode} role="img" title={label} aria-label={`${label}, ${verificationLabels[result.status]}`}
        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${badgeColors[result.status]}`}>
        <ModeIcon size={13} strokeWidth={2.3} />
      </span>
    )
  })
}

export type KnowledgeNode = Node<{
  item: GraphNode
  expandable: boolean
  collapsed: boolean
  toggle: (id: string) => void
}, 'knowledge'>

function CustomNode({ data }: NodeProps<KnowledgeNode>) {
  const { item, expandable, collapsed, toggle } = data
  const Icon = icons[item.node_type]
  const { stats } = item
  const total = stats ? Object.values(stats).reduce((a, b) => a + b, 0) : 0
  const color = statusColors[item.status]
  const verified = item.verified_status
  const mark = verified && (
    <span role="img" aria-label={verificationLabels[verified]} title={verificationLabels[verified]}>
      {marks[verified]}
    </span>
  )
  return (
    <div className={`knowledge-card kind-${item.node_type}`} title={item.title}>
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center gap-1.5 text-[11px] font-bold">
        <Icon size={14} />{nodeTypes[item.node_type]}
        <span className={`ml-auto flex gap-1 ${expandable ? 'mr-7' : ''}`}>
          <ModeBadges item={item} />
        </span>
        {expandable && <button type="button" className="branch-toggle nodrag nopan"
          aria-label={`${collapsed ? 'Раскрыть' : 'Свернуть'} ${item.title}`}
          title={collapsed ? 'Раскрыть ветку' : 'Свернуть ветку'}
          aria-expanded={!collapsed} onClick={event => {
            event.stopPropagation()
            toggle(item.id)
          }}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        </button>}
      </div>
      <div className="line-clamp-2 text-[15px] font-extrabold leading-[18px] text-[#23253a]">{item.title}</div>
      {stats ? (
        <div className="flex items-center gap-3" title={`Освоено навыков: ${stats.known} из ${total}`}>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e5e6f1]">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${total ? 100 * stats.known / total : 0}%` }} />
          </div>
          <span className="text-xs font-bold tabular-nums text-slate-600">{stats.known}/{total}</span>
          {mark}
        </div>
      ) : (
        <span className="flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold text-slate-700"
          style={{ backgroundColor: color + '2b' }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          {statuses[item.status]} {mark}
        </span>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export default memo(CustomNode)
