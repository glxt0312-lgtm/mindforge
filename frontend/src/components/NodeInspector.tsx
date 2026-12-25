import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowRight, Check, Eye, PenLine, Trash2, X } from 'lucide-react'
import { api } from '../api/client'
import {
  nodeTypes, statuses, statusColors, statusKeys, type GraphNode, type NodeFields, type Status,
} from '../types'

const MarkdownPreview = lazy(() => import('./MarkdownPreview'))

interface Props {
  node: GraphNode
  nodes: GraphNode[]
  close: () => void
  select: (id: string) => void
  saved: (deleted: boolean) => void
  setDirty: (dirty: boolean) => void
}

export default function NodeInspector({ node, nodes, close, select, saved, setDirty }: Props) {
  const [title, setTitle] = useState(node.title)
  const [status, setStatus] = useState(node.status)
  const [type, setType] = useState(node.node_type)
  const [notes, setNotes] = useState(node.content_md)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const changed = title !== node.title || status !== node.status || type !== node.node_type || notes !== node.content_md
  useEffect(() => {
    setDirty(changed)
    return () => setDirty(false)
  }, [changed, setDirty])

  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (confirm) await api.deleteNode(node.id)
      else {
        const updated = await api.updateNode(node.id, { title: title.trim(), node_type: type, status, content_md: notes })
        setTitle(updated.title)
      }
      saved(confirm)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения')
    } finally {
      setBusy(false)
    }
  }

  const children = node.node_type === 'topic'
    ? nodes.filter(n => n.parent_id === node.id && n.node_type === 'skill').sort((a, b) => a.order_index - b.order_index)
    : []
  return (
    <aside aria-label="Инспектор узла" className="inspector">
      <div className="flex h-[76px] shrink-0 items-center justify-between border-b px-5">
        <h2 className="text-lg font-extrabold tracking-tight">Карточка узла</h2>
        <button className="icon-btn" onClick={close} disabled={busy} aria-label="Закрыть карточку"><X size={19} /></button>
      </div>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); void submit() }}>
        <div className="min-h-0 flex-1 overflow-auto p-5">
          <fieldset className="grid min-w-0 gap-4" disabled={busy || confirm}>
            <label>Название
              <textarea rows={2} required name="title" value={title} onChange={e => setTitle(e.target.value)} />
            </label>
            <label>Тип узла
              <select value={type} onChange={e => setType(e.target.value as NodeFields['node_type'])}>
                {Object.entries(nodeTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="relative">Статус
              <span className="absolute bottom-4 left-3 h-2.5 w-2.5 rounded-full" style={{ background: statusColors[status] }} />
              <select className="pl-8" value={status} onChange={e => setStatus(e.target.value as Status)}>
                {statusKeys.map(key => <option key={key} value={key}>{statuses[key]}</option>)}
              </select>
            </label>
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[13px] font-bold">Заметки</span>
                <button className="flex items-center gap-1.5 text-xs font-bold text-indigo-600" type="button"
                  onClick={() => setPreview(!preview)}>
                  {preview ? <><PenLine size={15} /> Редактировать</> : <><Eye size={15} /> Предпросмотр</>}
                </button>
              </div>
              {preview ? (
                <Suspense fallback={<div className="notes-preview">Загрузка предпросмотра…</div>}>
                  <MarkdownPreview text={notes} />
                </Suspense>
              ) : (
                <>
                  <textarea aria-label="Заметки" rows={7} className="font-mono" placeholder="Напишите заметку в Markdown…"
                    value={notes} onChange={e => setNotes(e.target.value)} />
                  <p className="mt-2 text-xs text-slate-500">Markdown · Формулы $…$ и $$…$$</p>
                </>
              )}
            </div>
          </fieldset>
          {children.length > 0 && (
            <section className="mt-6">
              <h3 className="eyebrow mb-2">Навыки · {children.length}</h3>
              {children.map(child => (
                <button key={child.id} type="button" className="flex w-full items-center gap-2 rounded-lg p-2 text-left text-[13px] hover:bg-slate-50"
                  onClick={() => select(child.id)}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: statusColors[child.status] }} />
                  {child.title}<ArrowRight className="ml-auto shrink-0" size={14} />
                </button>
              ))}
            </section>
          )}
        </div>
        <div className="shrink-0 border-t p-5">
          {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
          {confirm && <p className="mb-3 text-sm">Удалить этот узел и его связи? Остальные узлы сохранятся.</p>}
          <div className="flex items-center justify-between gap-2">
            {confirm
              ? <button type="button" className="btn secondary" onClick={() => setConfirm(false)}>Отмена</button>
              : <button type="button" aria-label="Удалить узел" className="icon-btn text-red-600"
                  disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={18} /></button>}
            <button className={`btn ${confirm ? 'danger' : 'primary'}`} type="submit"
              disabled={busy || (!confirm && (!title.trim() || !changed))}>
              {busy ? 'Подождите…' : confirm ? 'Удалить' : changed ? 'Сохранить' : <><Check size={16} /> Сохранено</>}
            </button>
          </div>
        </div>
      </form>
    </aside>
  )
}
