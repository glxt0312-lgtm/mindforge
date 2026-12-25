import type { GraphNode } from './types'

const stepX = 334
const stepY = 164

export function position(node: GraphNode, index: number) {
  return {
    x: node.position_x ?? index % 3 * stepX,
    y: node.position_y ?? Math.floor(index / 3) * stepY,
  }
}

// A simple grid for manual editing. Existing positions stay as the user left them.
export function nextPosition(nodes: GraphNode[], parentId: string | null) {
  const occupied = nodes.map(position)
  const parent = occupied[nodes.findIndex(n => n.id === parentId)]
  for (let i = 0; ; i++) {
    const x = parent ? parent.x + stepX : i % 3 * stepX
    const y = parent ? parent.y + i * stepY : Math.floor(i / 3) * stepY
    if (occupied.every(p => Math.abs(x - p.x) >= 250 || Math.abs(y - p.y) >= 128)) {
      return { position_x: x, position_y: y }
    }
  }
}
