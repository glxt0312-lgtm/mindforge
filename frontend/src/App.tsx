import { useEffect, useState } from 'react'
import { AlertCircle, GitFork, Link2, LoaderCircle, Menu, Plus } from 'lucide-react'
import { api } from './api/client'
import { EmptyCanvas } from './components/EmptyCanvas'
import Editor, { type Dialog } from './components/Editor'
import GraphCanvas from './components/GraphCanvas'
import WorkspaceSidebar, { WorkspaceIcon } from './components/WorkspaceSidebar'
import type { Graph, Workspace } from './types'

const lastWorkspace = 'mindforge.workspace'

export default function App() {
  const [items, setItems] = useState<Workspace[]>([])
  const [selected, setSelected] = useState(() => localStorage.getItem(lastWorkspace))
  const [graph, setGraph] = useState<Graph | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [sidebar, setSidebar] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const active = items.find(item => item.id === selected)

  function refresh() {
    setRevision(rev => rev + 1)
  }

  useEffect(() => {
    let current = true
    async function load() {
      setError('')
      try {
        const list = await api.workspaces()
        if (!current) return
        const workspace = list.find(item => item.id === selected) ?? list[0]
        const data = workspace ? await api.graph(workspace.id) : null
        if (!current) return
        setItems(list)
        setGraph(data)
        if (workspace) {
          localStorage.setItem(lastWorkspace, workspace.id)
        } else {
          localStorage.removeItem(lastWorkspace)
        }
        setSelected(workspace?.id ?? null)
      } catch {
        if (current) setError('Не удалось загрузить граф. Проверьте, что бэкенд запущен.')
      } finally {
        if (current) setLoading(false)
      }
    }
    void load()
    return () => { current = false }
  }, [selected, revision])

  function select(id: string) {
    setSidebar(false)
    if (id !== selected) {
      setGraph(null)
      setLoading(true)
      setSelected(id)
    }
  }

  function open(next: Dialog) {
    setSidebar(false)
    setDialog(next)
  }

  function saved(newId?: string) {
    setDialog(null)
    if (newId) select(newId)
    refresh()
  }

  async function move(id: string, x: number, y: number) {
    try {
      const moved = await api.updateNode(id, { position_x: x, position_y: y })
      setGraph(previous => previous && ({
        ...previous,
        nodes: previous.nodes.map(n => n.id === moved.id ? moved : n),
      }))
    } catch {
      setError('Не удалось сохранить положение узла. Загрузите граф заново.')
    }
  }

  return (
    <div className="flex h-dvh">
      <WorkspaceSidebar items={items} active={active} open={sidebar} connected={!loading && !error}
        onClose={() => setSidebar(false)} onSelect={select}
        onEdit={item => open({ kind: 'workspace', item })} onHelp={() => open({ kind: 'help' })} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[76px] shrink-0 items-center gap-2 border-b border-[#e7e8f0] bg-white px-3 md:gap-3 md:px-6">
          <button className="icon-btn md:hidden" onClick={() => setSidebar(true)} aria-label="Пространства"><Menu size={20} /></button>
          <WorkspaceIcon workspace={active} size={21} className="hidden shrink-0 text-[#7564d9] sm:block" />
          <h1 className="truncate text-lg font-extrabold tracking-tight" title={active?.description}>
            {active?.name ?? 'Граф знаний'}
          </h1>
          {active && graph && !error && (
            <>
              <div className="flex items-center gap-3 text-xs font-semibold text-slate-500">
                <span className="hidden items-center gap-1.5 border-l pl-3 lg:flex" title="Узлы">
                  <GitFork size={16} /> Узлов {graph.nodes.length}
                </span>
                <button className="flex items-center gap-1.5 hover:text-indigo-600 disabled:cursor-default disabled:text-slate-500"
                  disabled={!graph.edges.length} onClick={() => open({ kind: 'links' })} title="Связи графа">
                  <Link2 size={16} /> <span className="hidden lg:inline">Связей</span> {graph.edges.length}
                </button>
              </div>
              <div className="ml-auto flex shrink-0 gap-2">
                {graph.nodes.length >= 2 && <button className="btn secondary" onClick={() => open({ kind: 'edge' })} aria-label="Связать">
                  <Link2 size={17} /><span className="hidden sm:inline">Связать</span>
                </button>}
                {graph.nodes.length > 0 && <button className="btn primary" onClick={() => open({ kind: 'node' })} aria-label="Добавить узел">
                  <Plus size={17} /><span className="hidden sm:inline">Добавить узел</span>
                </button>}
              </div>
            </>
          )}
        </header>
        <div className="canvas">
          {error ? (
            <div className="empty-canvas flex-col gap-4" role="alert">
              <AlertCircle className="text-red-500" />{error}
              <button className="btn secondary" onClick={refresh}>Загрузить заново</button>
            </div>
          ) : loading ? (
            <div className="empty-canvas"><LoaderCircle aria-label="Загрузка" className="animate-spin text-indigo-500" /></div>
          ) : graph?.nodes.length ? (
            <GraphCanvas key={selected} graph={graph} move={move}
              editNode={item => open({ kind: 'node', item })}
              editEdge={item => open({ kind: 'edge', item })}
              connect={(source, target) => open({ kind: 'edge', source, target })} />
          ) : (
            <EmptyCanvas workspace={!!active} create={() => open(active ? { kind: 'node' } : { kind: 'workspace' })} />
          )}
        </div>
      </main>
      {dialog && <Editor key={dialog.kind} dialog={dialog} graph={graph ?? { nodes: [], edges: [] }}
        workspaceId={active?.id ?? ''} saved={saved} close={() => setDialog(null)} open={open} />}
    </div>
  )
}
