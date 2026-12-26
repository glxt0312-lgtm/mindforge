import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Background, Controls, MarkerType, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow,
  useStore, type Edge,
} from '@xyflow/react'
import { ListCollapse, SearchX } from 'lucide-react'
import { card, positions, visibleGraph } from '../positions'
import type { Filters, Graph, GraphEdge, GraphNode } from '../types'
import CustomNode, { type KnowledgeNode } from './CustomNode'

interface Props {
  graph: Graph
  filters: Filters
  selected?: string
  second?: string
  editNode: (node: GraphNode, shift: boolean) => void
  editEdge: (edge: GraphEdge) => void
  connect: (source: string, target: string) => void
  move: (id: string, x: number, y: number) => void
  resetFilters: () => void
}

const nodeTypes = { knowledge: CustomNode }
const controls = {
  'controls.zoomIn.ariaLabel': 'Приблизить',
  'controls.zoomOut.ariaLabel': 'Отдалить',
  'controls.fitView.ariaLabel': 'Показать весь граф',
}
const fitOptions = { padding: 0.15, maxZoom: 1 }
const expanded = new Set<string>()
const largeGraphThreshold = 80

function closedTopics(graph: Graph) {
  return new Set(graph.nodes.filter(n => n.node_type === 'topic').map(n => n.id))
}

function Flow({ graph, filters, selected, second, editNode, editEdge, connect, move, resetFilters }: Props) {
  const { setViewport } = useReactFlow()
  const width = useStore(state => state.width)
  const height = useStore(state => state.height)
  const [collapsed, setCollapsed] = useState(() => graph.nodes.length > largeGraphThreshold ? closedTopics(graph) : expanded)
  const [override, setOverride] = useState<{ filters: Filters; ids: Set<string> }>()
  const filtering = !!filters.search.trim() || filters.statuses.length > 0
  const hidden = filtering ? (override?.filters === filters ? override.ids : expanded) : collapsed
  const anchor = useRef<string>()
  // A skill can also be opened from the list in a collapsed topic's inspector.
  useLayoutEffect(() => {
    if (!selected || filtering) return
    const parent = graph.nodes.find(n => n.id === selected)?.parent_id
    if (parent) setCollapsed(previous => {
      if (!previous.has(parent)) return previous
      const ids = new Set(previous)
      ids.delete(parent)
      return ids
    })
  }, [selected, filtering, graph.nodes])
  const toggle = useCallback((id: string) => {
    const ids = new Set(hidden)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    anchor.current = id
    if (filtering) setOverride({ filters, ids })
    else setCollapsed(ids)
  }, [hidden, filters, filtering])

  const visible = useMemo(() => visibleGraph(graph, hidden, filters), [graph, hidden, filters])
  const points = useMemo(() => positions(visible), [visible])
  const cards = useMemo(() => visible.nodes.map((item): KnowledgeNode => ({
    id: item.id, type: 'knowledge', ...card, position: points.get(item.id)!,
    data: { item, expandable: visible.parents.has(item.id), collapsed: hidden.has(item.id), toggle },
    ariaLabel: item.title, className: selected === item.id || second === item.id ? 'inspected' : '',
  })), [visible, points, hidden, toggle, selected, second])
  const [nodes, setNodes, onNodesChange] = useNodesState(cards)
  useLayoutEffect(() => { setNodes(cards) }, [cards, setNodes])

  const edges = useMemo(() => visible.edges.map((edge): Edge => ({
    id: edge.id,
    source: edge.source_id,
    target: edge.target_id,
    label: edge.label,
    interactionWidth: 24,
    style: { strokeWidth: 2, stroke: '#a293e5' },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#a293e5' },
    labelStyle: { fontWeight: 650, fill: '#625195' },
    labelBgBorderRadius: 5,
    labelBgPadding: [7, 4],
  })), [visible.edges])

  // Reframe on navigation, not on every PATCH or drag. Keep large trees readable.
  const ids = visible.nodes.map(n => n.id).join(',')
  const lastFrame = useRef('')
  const lastSelection = useRef<{ id: string; ids: string }>()
  useLayoutEffect(() => {
    const frame = [width, height, ids, selected].join(':')
    if (!points.size) {
      lastFrame.current = ''
      return
    }
    if (!width || !height || lastFrame.current === frame) return
    lastFrame.current = frame
    // Stay near the previously inspected card when the side panel closes.
    if (selected) lastSelection.current = { id: selected, ids }
    else if (lastSelection.current?.ids !== ids) lastSelection.current = undefined
    const target = anchor.current ?? lastSelection.current?.id
    const point = target && points.get(target)
    const branch = !!anchor.current
    anchor.current = undefined
    if (point) {
      const zoom = Math.min(1, Math.max(0.6, (width - 64) / 572))
      const center = branch ? 286 : card.width / 2
      void setViewport({ x: width / 2 - (point.x + center) * zoom,
        y: height / 2 - (point.y + card.height / 2) * zoom, zoom }, { duration: 180 })
      return
    }
    const xs = [...points.values()].map(p => p.x)
    const ys = [...points.values()].map(p => p.y)
    const left = Math.min(...xs)
    const top = Math.min(...ys)
    const w = Math.max(...xs) - left + card.width
    const h = Math.max(...ys) - top + card.height
    const zoom = Math.max(0.76, Math.min(1, (width - 60) / w, (height - 90) / h))
    void setViewport({
      x: Math.max(30, (width - w * zoom) / 2) - left * zoom,
      y: Math.max(32, (height - h * zoom) / 2) - top * zoom, zoom,
    })
  }, [points, ids, width, height, selected, setViewport])

  if (!cards.length) return (
    <div className="empty-canvas flex-col gap-4">
      <SearchX size={30} className="text-violet-500" />
      <h2 className="text-lg font-bold">Совпадений нет</h2>
      <button type="button" className="btn secondary" onClick={resetFilters}>Сбросить поиск и фильтры</button>
    </div>
  )

  return (
    <>
      <ReactFlow<KnowledgeNode> nodes={nodes} nodeTypes={nodeTypes} edges={edges} onNodesChange={onNodesChange}
        onNodeDragStop={(_, node) => move(node.id, node.position.x, node.position.y)}
        selectionKeyCode={null} onNodeClick={(event, node) => editNode(node.data.item, event.shiftKey)}
        onEdgeClick={(_, edge) => editEdge(visible.edges.find(e => e.id === edge.id)!)}
        onConnect={c => connect(c.source, c.target)}
        isValidConnection={c => c.source !== c.target}
        deleteKeyCode={null} nodesConnectable onlyRenderVisibleElements={cards.length > largeGraphThreshold}
        minZoom={0.01} maxZoom={2} elementsSelectable={false}
        aria-label="Граф знаний" ariaLabelConfig={controls}>
        <Background color="#d9d9e6" gap={22} size={1.25} />
        <Controls showInteractive={false} orientation="horizontal" fitViewOptions={fitOptions}
          aria-label="Масштаб" />
      </ReactFlow>
      {(visible.parents.size > 0 || filtering) && (
        <div className="absolute bottom-6 right-4 flex items-center gap-2 rounded-xl border bg-white px-3 py-2 text-xs font-bold text-slate-600 shadow-sm">
          <span>Видно {cards.length} из {graph.nodes.length}</span>
          {!filtering && <button type="button" title="Свернуть направления" aria-label="Свернуть направления"
            className="text-indigo-600" onClick={() => setCollapsed(closedTopics(graph))}><ListCollapse size={17} /></button>}
        </div>
      )}
    </>
  )
}

export default function GraphCanvas(props: Props) {
  return <ReactFlowProvider><Flow {...props} /></ReactFlowProvider>
}
