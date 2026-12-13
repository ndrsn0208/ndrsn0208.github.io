import { useEffect } from 'react'
import TeasePlayStudio from './TeasePlayStudio'

export default function TeasePlayPage() {
  useEffect(() => {
    const prev = document.title
    document.title = 'Human-Play Studio · TEASE · Zekun Wang'
    return () => { document.title = prev }
  }, [])

  return <TeasePlayStudio />
}
