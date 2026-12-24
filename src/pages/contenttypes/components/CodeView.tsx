import { useEffect, useRef } from 'react'
import { useSelector } from 'react-redux'
import { IRootState } from '../../../store'

/** Read-only Monaco view of a text, e.g. field or template XML. */
const CodeView = ({ value, language = 'xml', height = 400 }: { value: string; language?: string; height?: number | string }) => {
  const divRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const { isDark } = useSelector((state: IRootState) => state.home)
  // Latest value, so a recreated editor starts with it.
  const valueRef = useRef(value)
  valueRef.current = value

  useEffect(() => {
    if (!divRef.current) return
    const editor = monaco.editor.create(divRef.current, {
      model: monaco.editor.createModel(valueRef.current, language),
      readOnly: true,
      minimap: { enabled: false },
      fontSize: 12,
      wordWrap: 'on',
      scrollBeyondLastLine: false,
      automaticLayout: true,
      stickyScroll: { enabled: false },
    })
    editorRef.current = editor
    return () => {
      editor.getModel()?.dispose()
      editor.dispose()
      editorRef.current = null
    }
  }, [language])

  useEffect(() => {
    if (editorRef.current && editorRef.current.getValue() !== value) editorRef.current.setValue(value)
  }, [value])

  useEffect(() => {
    monaco.editor.setTheme(isDark ? 'vs-dark' : 'vs')
  }, [isDark])

  return <div ref={divRef} style={{ height, border: '1px solid rgba(128,128,128,0.4)' }} />
}

export default CodeView

/** Copies text in the DevTools panel, where the async clipboard API isn't always allowed. */
export function copyText(text: string) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  document.body.removeChild(textarea)
}

export function downloadText(text: string, fileName: string, type = 'application/xml') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
