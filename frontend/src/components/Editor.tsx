import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, Trash2, X } from 'lucide-react'
import { api } from '../api/client'
import {
  nodeTypes, relations, statuses, workspaceTypes,
  type EdgeFields, type Graph, type GraphEdge, type GraphNode, type ImportSummary,
  type NodeFields, type Workspace, type WorkspaceFields,
} from '../types'

export type Dialog =
  | { kind: 'workspace'; item?: Workspace }
  | { kind: 'node' }
  | { kind: 'import'; workspace: Workspace }
  | { kind: 'edge'; item?: GraphEdge; source?: string; target?: string }
  | { kind: 'links' }
  | { kind: 'help' }

interface Props {
  dialog: Dialog
  workspaceId: string
  graph: Graph
  close: () => void
  saved: (newId?: string, summary?: ImportSummary) => void
  open: (dialog: Dialog) => void
}

function options(values: Record<string, string>) {
  return Object.entries(values).map(([key, text]) => <option key={key} value={key}>{text}</option>)
}

function WorkspaceForm({ item }: { item?: Workspace }) {
  return (
    <>
      <label>Название
        <input name="name" required pattern=".*\S.*" defaultValue={item?.name} placeholder="Например, Skill RoadMap" />
      </label>
      <label>Тип пространства
        <select name="type" defaultValue={item?.type}>{options(workspaceTypes)}</select>
      </label>
      <label>Описание
        <textarea name="description" rows={3} defaultValue={item?.description} placeholder="Что вы хотите изучить?" />
      </label>
    </>
  )
}

function NodeForm({ nodes }: { nodes: GraphNode[] }) {
  return (
    <>
      <label>Название
        <input name="title" required pattern=".*\S.*" placeholder="Например, Линейная алгебра" />
      </label>
      <div className="grid gap-4 sm:grid-cols-[2fr_3fr]">
        <label>Тип узла
          <select name="node_type">{options(nodeTypes)}</select>
        </label>
        <label>Статус
          <select name="status">{options(statuses)}</select>
        </label>
      </div>
      {nodes.length > 0 && (
        <label>Родительский узел
          <select name="parent_id">
            <option value="">Без родителя</option>
            {nodes.map(node => <option key={node.id} value={node.id}>{node.title}</option>)}
          </select>
        </label>
      )}
      <label>Заметки
        <textarea name="content_md" rows={4} placeholder="Определения, ссылки или примеры" />
      </label>
    </>
  )
}

function EdgeForm({ dialog, nodes }: { dialog: Extract<Dialog, {kind: 'edge'}>; nodes: GraphNode[] }) {
  const { item, source, target } = dialog
  const [from, setFrom] = useState(item?.source_id ?? source ?? nodes[0].id)
  return (
    <>
      <label>Откуда
        <select name="source_id" value={from} onChange={event => setFrom(event.target.value)}>
          {nodes.map(node => <option key={node.id} value={node.id}>{node.title}</option>)}
        </select>
      </label>
      <label>Куда
        <select name="target_id" defaultValue={item?.target_id ?? target}>
          {nodes.filter(node => node.id !== from).map(node => <option key={node.id} value={node.id}>{node.title}</option>)}
        </select>
      </label>
      <label>Тип связи
        <select name="relation_type" defaultValue={item?.relation_type}>{options(relations)}</select>
      </label>
      <label>Подпись
        <input name="label" defaultValue={item?.label} placeholder="Необязательно" />
      </label>
    </>
  )
}

function Help() {
  return (
    <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-slate-600">
      <li>Создайте пространство для курса, исследования или личных заметок. В каждом хранится отдельный граф.</li>
      <li>Импортируйте RoadMap из .xlsx. Стрелки на карточках скрывают и раскрывают ветки. Поиск и фильтры показывают путь к совпадениям.</li>
      <li>Добавьте узел. Чтобы сразу связать его с существующим, выберите родителя в форме.</li>
      <li>Перетащите точку с правого края одного узла на левый край другого или нажмите «Связать».</li>
      <li>Нажмите на узел или линию связи для изменения и удаления. Все связи можно открыть по счётчику вверху.</li>
      <li>Откройте «Экзаменатор» для проверки навыка. Для сравнения выберите второй узел в панели или щёлкните по нему с зажатой Shift.</li>
      <li>Перетаскивайте узлы и холст мышью. Колесо меняет масштаб. Кнопка в виде рамки показывает весь граф.</li>
    </ol>
  )
}

function heading(dialog: Dialog) {
  switch (dialog.kind) {
    case 'help': return 'Как работать с графом'
    case 'links': return 'Связи графа'
    case 'workspace': return dialog.item ? 'Изменить пространство' : 'Новое пространство'
    case 'node': return 'Новый узел'
    case 'import': return 'Импорт RoadMap (.xlsx)'
    case 'edge': return dialog.item ? 'Изменить связь' : 'Новая связь'
  }
}

export default function Editor({ dialog, workspaceId, graph, close, open, saved }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [replace, setReplace] = useState(false)
  const item = 'item' in dialog ? dialog.item : undefined
  const { nodes, edges } = graph

  useEffect(() => {
    const modal = ref.current!
    modal.showModal()
    modal.querySelector<HTMLElement>('input, select')?.focus()
    return () => modal.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')
    setError('')
    setBusy(true)
    try {
      let nextId: string | undefined
      if (dialog.kind === 'import') {
        const file = form.get('file')
        if (!(file instanceof File)) throw new Error('Выберите файл .xlsx')
        saved(undefined, await api.importXlsx(dialog.workspace.id, file, replace))
        return
      } else if (dialog.kind === 'workspace') {
        const data: WorkspaceFields = {
          name: field('name'),
          type: field('type') as WorkspaceFields['type'],
          description: field('description'),
        }
        if (dialog.item && confirm) await api.deleteWorkspace(dialog.item.id)
        else if (dialog.item) await api.updateWorkspace(dialog.item.id, data)
        else nextId = (await api.createWorkspace(data)).id
      } else if (dialog.kind === 'node') {
        const data: NodeFields = {
          title: field('title'),
          node_type: field('node_type') as NodeFields['node_type'],
          content_md: field('content_md'),
          status: field('status') as NodeFields['status'],
        }
        await api.createNode(workspaceId, { ...data, parent_id: field('parent_id') || null })
      } else if (dialog.kind === 'edge') {
        const data: EdgeFields = {
          source_id: field('source_id'),
          target_id: field('target_id'),
          label: field('label'),
          relation_type: field('relation_type') as EdgeFields['relation_type'],
        }
        if (dialog.item && confirm) await api.deleteEdge(dialog.item.id)
        else if (dialog.item) await api.updateEdge(dialog.item.id, data)
        else await api.createEdge(workspaceId, data)
      }
      saved(nextId)
    } catch (err) {
      setBusy(false)
      setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения')
    }
  }

  const nodeTitle = (id: string) => nodes.find(n => n.id === id)?.title
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => {
      event.preventDefault()
      if (!busy) close()
    }}>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="text-xl font-extrabold tracking-tight" id="dialog-title">{confirm ? 'Подтвердите удаление' : heading(dialog)}</h2>
        <button className="icon-btn" onClick={close} disabled={busy} aria-label="Закрыть"><X size={19} /></button>
      </div>
      {dialog.kind === 'help' ? <Help /> : dialog.kind === 'links' ? (
        <div className="flex flex-col gap-2">
          {edges.map(edge => (
            <button key={edge.id} className="rounded-xl border p-3 text-left hover:bg-violet-50" onClick={() => open({ kind: 'edge', item: edge })}>
              <span className="flex items-center gap-2 text-sm font-bold">
                <span className="truncate">{nodeTitle(edge.source_id)}</span>
                <ArrowRight size={15} className="shrink-0 text-violet-500" />
                <span className="truncate">{nodeTitle(edge.target_id)}</span>
              </span>
              <span className="text-xs text-slate-500">{relations[edge.relation_type]} {edge.label}</span>
            </button>
          ))}
          <button className="btn secondary mt-2" onClick={() => open({ kind: 'edge' })}><Plus size={16}/> Новая связь</button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <fieldset className="grid gap-4" hidden={confirm} disabled={busy || confirm}>
            {dialog.kind === 'workspace' && <WorkspaceForm item={dialog.item} />}
            {dialog.kind === 'import' && <>
              <label>Файл Excel
                <input type="file" name="file" accept=".xlsx" required />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="mt-0 h-4 w-4 accent-indigo-600"
                  checked={replace} onChange={event => setReplace(event.target.checked)} />
                Заменить текущую карту
              </label>
              <p className={`text-sm leading-6 ${replace ? 'text-red-700' : 'text-slate-600'}`}>
                {replace
                  ? `Все узлы, заметки и связи в «${dialog.workspace.name}» будут удалены. Отменить замену нельзя.`
                  : `Карта добавится в «${dialog.workspace.name}». Повторная загрузка создаст ещё одну копию.`}
              </p>
            </>}
            {dialog.kind === 'node' && <NodeForm nodes={nodes} />}
            {dialog.kind === 'edge' && <EdgeForm dialog={dialog} nodes={nodes} />}
          </fieldset>
          {confirm && <p className="text-sm leading-6 text-slate-600">
            {dialog.kind === 'workspace' && `Удалить «${dialog.item?.name}» со всеми узлами и связями?`}
            {dialog.kind === 'edge' && 'Удалить связь? Оба узла останутся на холсте.'}
          </p>}
          {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
          <div className="mt-7 flex items-center justify-end gap-2">
            {item && !confirm && <button type="button" className="icon-btn mr-auto text-red-600" title="Удалить" aria-label="Удалить"
              disabled={busy} onClick={() => { setError(''); setConfirm(true) }}><Trash2 size={18} /></button>}
            <button type="button" className="btn secondary" disabled={busy}
              onClick={() => confirm ? setConfirm(false) : close()}>Отмена</button>
            <button className={`btn ${confirm || replace ? 'danger' : 'primary'}`} type="submit" disabled={busy}>
              {busy ? 'Подождите…' : replace ? 'Заменить карту' : dialog.kind === 'import' ? 'Импортировать' : confirm ? 'Удалить' : item ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
