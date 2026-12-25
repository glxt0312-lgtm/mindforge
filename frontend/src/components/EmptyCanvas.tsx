import { BookOpen, Layers3, Lightbulb, Plus, Sparkle } from 'lucide-react'

function GraphIllustration() {
  return (
    <div className="illustration" aria-hidden="true">
      <svg viewBox="0 0 300 157" fill="none" stroke="#af9bf6" strokeWidth="2">
        <path d="M150 52C150 102 60 49 60 106M150 52C150 104 241 50 241 106" />
        <g fill="white">
          <circle cx="150" cy="57" r="4" /><circle cx="60" cy="103" r="4" />
          <circle cx="241" cy="103" r="4" />
        </g>
      </svg>
      <div className="sample sample-root"><Layers3 /><i /></div>
      <div className="sample sample-left"><BookOpen /><i /></div>
      <div className="sample sample-right"><Lightbulb /><i /></div>
      <Sparkle className="absolute left-8 top-8 fill-indigo-200 text-indigo-200" size={15} />
      <Sparkle className="absolute right-7 top-4 fill-violet-300 text-violet-300" size={21} />
    </div>
  )
}

export function EmptyCanvas({ workspace, create }: { workspace: boolean; create: () => void }) {
  return (
    <section className="empty-canvas">
      <div className="relative flex flex-col items-center">
        <GraphIllustration />
        <h2 className="mt-7 text-2xl font-extrabold tracking-tight">
          {workspace ? 'Добавьте первый узел' : 'Создайте первое пространство'}
        </h2>
        <p className="mb-6 mt-2 max-w-[360px] text-sm font-medium leading-6 text-slate-500">
          {workspace
            ? 'Начните с темы, навыка или заметки. Затем соедините узлы, чтобы построить граф.'
            : 'Соберите навыки, идеи и заметки в граф знаний. У каждого пространства свой граф.'}
        </p>
        <button className="btn primary" onClick={create}>
          <Plus size={18} />{workspace ? 'Создать узел' : 'Создать пространство'}
        </button>
      </div>
    </section>
  )
}
