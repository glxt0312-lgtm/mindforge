import dagre from '@dagrejs/dagre'
import type { XYPosition } from '@xyflow/react'
import type { Filters, Graph, GraphNode } from './types'

const { graphlib, layout } = dagre
export const card = { width: 248, height: 108 }

export function visibleGraph(graph: Graph, collapsed: Set<string>, filters: Filters) {
  const query = filters.search.trim().toLowerCase()
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const included = new Set<string>()
  for (const node of graph.nodes) {
    if (filters.statuses.length && (
      node.node_type === 'topic' || node.node_type === 'domain' || !filters.statuses.includes(node.status)
    )) continue
    if (query && !node.title.toLowerCase().includes(query)) continue
    // Keep the complete path to every match, even if a parent has a different status.
    let current: GraphNode | undefined = node
    while (current && !included.has(current.id)) {
      included.add(current.id)
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
  }

  const parents = new Set<string>()
  const visible = new Set<string>()
  const nodes = graph.nodes.filter(node => {
    if (!included.has(node.id)) return false
    let parent = node.parent_id
    if (parent) parents.add(parent)
    while (parent) {
      if (collapsed.has(parent)) return false
      parent = byId.get(parent)?.parent_id ?? null
    }
    visible.add(node.id)
    return true
  })
  const edges = graph.edges.filter(e => visible.has(e.source_id) && visible.has(e.target_id))
  return { nodes, edges, parents }
}

// Lay out independent trees separately so ten domains don't form one very tall column.
export function positions({ nodes, edges }: Graph) {
  const forest = new graphlib.Graph()
  for (const node of nodes) forest.setNode(node.id)
  const hierarchy = edges.filter(edge => edge.relation_type === 'hierarchy')
  for (const e of hierarchy.length ? hierarchy : edges) forest.setEdge(e.source_id, e.target_id)
  const components = graphlib.alg.components(forest)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const trees = components.map(ids => {
    const tree = new graphlib.Graph().setGraph({
      rankdir: 'LR', nodesep: 18, ranksep: 76, ranker: 'longest-path',
      align: ids.length > 14 ? 'UL' : undefined,
    })
    for (const id of ids) tree.setNode(id, { ...card })
    for (const id of ids) {
      for (const target of forest.successors(id) ?? []) tree.setEdge(id, target, {})
    }
    if (ids.length > 1) layout(tree)
    else Object.assign(tree.node(ids[0]), { x: card.width / 2, y: card.height / 2 })

    // Dagre may reorder interchangeable leaf nodes. Keep Excel's difficulty order.
    for (const id of ids) {
      const leaves = (tree.successors(id) ?? []).filter(child =>
        byId.get(child)?.node_type === 'skill' && !tree.outEdges(child)?.length)
      const rows = leaves.map(child => tree.node(child).y).sort((a, b) => a - b)
      leaves.sort((a, b) => byId.get(a)!.order_index - byId.get(b)!.order_index)
      leaves.forEach((child, i) => { tree.node(child).y = rows[i] })
    }
    return { tree, ids, width: tree.graph().width ?? card.width, height: tree.graph().height ?? card.height }
  })

  const width = Math.max(card.width, ...trees.map(t => t.width))
  const columns = Math.min(trees.length, width <= card.width ? 3 : nodes.length > 12 ? 2 : 1)
  const heights = Array<number>(columns).fill(0)
  const result = new Map<string, XYPosition>()
  const positioned = nodes.filter(n => n.position_x !== null && n.position_y !== null)
  // Preserve saved manual positions and move automatic cards clear of them.
  function place(id: string, x: number, y: number) {
    if (positioned.length) {
      for (const p of [...result.values()].sort((a, b) => a.y - b.y)) {
        if (Math.abs(p.x - x) < card.width + 12 && Math.abs(p.y - y) < card.height + 12) {
          y = p.y + card.height + 18
        }
      }
    }
    result.set(id, { x, y })
  }
  for (const node of positioned) place(node.id, node.position_x!, node.position_y!)
  for (const { tree, ids, height } of trees) {
    const column = heights.indexOf(Math.min(...heights))
    const left = column * (width + 64)
    for (const id of ids) {
      if (result.has(id)) continue
      const { x, y } = tree.node(id)
      place(id, left + x - card.width / 2, heights[column] + y - card.height / 2)
    }
    heights[column] += height + 42
  }
  return result
}
