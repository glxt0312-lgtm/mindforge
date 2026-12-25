import { useEffect, useMemo } from 'react'
import {
  Background, Controls, MarkerType, Position, ReactFlow, ReactFlowProvider,
  useNodesState, useReactFlow, type Edge, type Node,
} from '@xyflow/react'
import { BookMarked, FileText, Layers3, Lightbulb, Network, NotebookPen } from 'lucide-react'
import { position } from '../positions'
import { nodeTypes, statuses, type Graph, type GraphEdge, type GraphNode } from '../types'

interface Props {
  graph: Graph
  editNode: (node: GraphNode) => void
  editEdge: (edge: GraphEdge) => void
  connect: (source: string, target: string) => void
  move: (id: string, x: number, y: number) => void
}

const icons = {
  skill: BookMarked, domain: Layers3, topic: Network,
  paper: FileText, concept: Lightbulb, note: NotebookPen,
}
const statusColors = {
  unreviewed: '#e5e7eb', not_needed: '#9ca3af', maybe_needed: '#60a5fa',
  want_to_learn: '#f97316', learning: '#eab308', known: '#22c55e',
}
const fitOptions = { padding: 0.2, maxZoom: 1 }
const controls = {
  'controls.zoomIn.ariaLabel': 'Приблизить',
  'controls.zoomOut.ariaLabel': 'Отдалить',
  'controls.fitView.ariaLabel': 'Показать весь граф',
}

function asFlowNode(node: GraphNode, index: number): Node {
  const Icon = icons[node.node_type]
  return {
    id: node.id,
    position: position(node, index),
    targetPosition: Position.Left,
    sourcePosition: Position.Right,
    ariaLabel: node.title,
    data: {
      label: (
        <div title={node.title}>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7260d8]">
            <Icon size={15} /> {nodeTypes[node.node_type]}
          </div>
          <div className="my-2 truncate text-base font-extrabold tracking-tight">{node.title}</div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColors[node.status] }} />
            {statuses[node.status]}
          </div>
        </div>
      ),
    },
  }
}

function Flow({ graph, editNode, editEdge, connect, move }: Props) {
  const { fitView } = useReactFlow()
  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes.map(asFlowNode))
  useEffect(() => { setNodes(graph.nodes.map(asFlowNode)) }, [graph.nodes, setNodes])
  useEffect(() => {
    void fitView({ ...fitOptions, duration: 220 })
  }, [fitView, nodes.length])

  const edges = useMemo(() => graph.edges.map((edge): Edge => ({
    id: edge.id,
    source: edge.source_id,
    target: edge.target_id,
    label: edge.label,
    interactionWidth: 24,
    style: { strokeWidth: 2, stroke: '#a293e5' },
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, color: '#a293e5' },
    labelStyle: { fontWeight: 650, fill: '#625195' },
    labelBgBorderRadius: 5,
    labelBgPadding: [7, 4],
  })), [graph.edges])

  return (
    <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange}
      onNodeDragStop={(_, node) => move(node.id, node.position.x, node.position.y)}
      onNodeClick={(_, node) => editNode(graph.nodes.find(n => n.id === node.id)!)}
      onEdgeClick={(_, edge) => editEdge(graph.edges.find(e => e.id === edge.id)!)}
      onConnect={c => connect(c.source, c.target)}
      isValidConnection={c => c.source !== c.target}
      deleteKeyCode={null} nodesConnectable fitView fitViewOptions={fitOptions}
      minZoom={0.1} maxZoom={2} elementsSelectable={false}
      aria-label="Граф знаний" ariaLabelConfig={controls}>
      <Background color="#d9d9e6" gap={22} size={1.25} />
      <Controls showInteractive={false} orientation="horizontal" fitViewOptions={fitOptions}
        aria-label="Масштаб" />
    </ReactFlow>
  )
}

export default function GraphCanvas(props: Props) {
  return <ReactFlowProvider><Flow {...props} /></ReactFlowProvider>
}
