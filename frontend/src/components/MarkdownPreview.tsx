import Markdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

export default function MarkdownPreview({ text }: { text: string }) {
  return (
    <div className="notes-preview">
      <Markdown skipHtml remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
        {text || 'Заметка пока пустая.'}
      </Markdown>
    </div>
  )
}
