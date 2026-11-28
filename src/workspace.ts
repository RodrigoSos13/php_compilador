import { useEffect, useState } from 'react'

export interface FileEntry { id: string; kind: 'file'; name: string; parent: string | null; content: string; baseline: string }
export interface FolderEntry { id: string; kind: 'folder'; name: string; parent: string | null; open: boolean }
export type Entry = FileEntry | FolderEntry
export type Workspace = ReturnType<typeof useWorkspace>

interface Callbacks { load: (file: FileEntry) => void; renameActive: (name: string) => void }

const storeKey = 'php-studio.files.v1'
const template = '<?php\n\n'
const uid = () => Math.random().toString(36).slice(2, 10)
const clean = (name: string) => name.trim().replace(/[\\/]/g, '_')
const phpName = (name: string) => clean(name).replace(/\.php$/i, '') + '.php'
const isFile = (entry: Entry): entry is FileEntry => entry.kind === 'file'
const blank = (): FileEntry => ({ id: uid(), kind: 'file', name: 'main.php', parent: null, content: template, baseline: template })

export function pathOf(entries: Entry[], entry: Entry): string {
  const parts = [entry.name]
  for (let parent = entry.parent; parent;) {
    const folder = entries.find(item => item.id === parent)
    if (!folder) break
    parts.unshift(folder.name)
    parent = folder.parent
  }
  return parts.join('/')
}

function initial(doc: { source: string; baseline: string; name: string }): { entries: Entry[]; activeId: string; openIds: string[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(storeKey) ?? 'null')
    if (Array.isArray(stored?.entries) && typeof stored?.activeId === 'string') {
      const entries = stored.entries as Entry[]
      if (entries.some(entry => entry.id === stored.activeId && isFile(entry))) {
        const files = new Set(entries.filter(isFile).map(entry => entry.id))
        const openIds = Array.isArray(stored.openIds)
          ? (stored.openIds as string[]).filter(id => files.has(id))
          : [stored.activeId as string]
        return {
          activeId: stored.activeId as string,
          openIds,
          entries: entries.map(entry => entry.id === stored.activeId && isFile(entry)
            ? { ...entry, name: doc.name, content: doc.source, baseline: doc.baseline } : entry),
        }
      }
    }
  } catch { /* começa só com o arquivo atual */ }
  const file: FileEntry = { ...blank(), name: doc.name, content: doc.source, baseline: doc.baseline }
  return { entries: [file], activeId: file.id, openIds: [file.id] }
}

export function useWorkspace(doc: { source: string; baseline: string; name: string }, { load, renameActive }: Callbacks) {
  const [state, setState] = useState(() => initial(doc))
  const [selectedId, select] = useState<string | null>(null)
  const { entries, activeId, openIds } = state

  
  useEffect(() => {
    setState(current => {
      const index = current.entries.findIndex(entry => entry.id === current.activeId)
      const entry = current.entries[index]
      if (!entry || !isFile(entry) || (entry.content === doc.source && entry.baseline === doc.baseline)) return current
      const next = current.entries.slice()
      next[index] = { ...entry, content: doc.source, baseline: doc.baseline }
      return { ...current, entries: next }
    })
  }, [doc.source, doc.baseline])

  useEffect(() => {
    try { localStorage.setItem(storeKey, JSON.stringify(state)) } catch { /* sem armazenamento local */ }
  }, [state])

  const setOpen = (id: string, open?: boolean) => setState(current => ({
    ...current,
    entries: current.entries.map(entry => entry.id === id && entry.kind === 'folder'
      ? { ...entry, open: open ?? !entry.open } : entry),
  }))
  const toggle = (id: string) => setOpen(id)
  const expand = (id: string) => setOpen(id, true)

  function open(id: string) {
    const entry = entries.find(item => item.id === id)
    select(id)
    if (!entry) return
    if (entry.kind === 'folder') { toggle(id); return }
    setState(current => ({
      ...current, activeId: id,
      openIds: current.openIds.includes(id) ? current.openIds : [...current.openIds, id],
    }))
    if (id !== activeId) load(entry)
  }

  function close(id: string) {
    const index = openIds.indexOf(id)
    if (index === -1) return
    const rest = openIds.filter(item => item !== id)
    const next = id === activeId && rest.length
      ? entries.find(item => item.id === rest[Math.min(index, rest.length - 1)])
      : undefined
    if (next && isFile(next)) {
      setState(current => ({ ...current, openIds: rest, activeId: next.id }))
      load(next)
    } else setState(current => ({ ...current, openIds: rest }))
  }

  function create(kind: 'file' | 'folder', parent: string | null, raw: string, content = template): string | null {
    if (!clean(raw)) return 'Digite um nome.'
    const name = kind === 'file' ? phpName(raw) : clean(raw)
    if (entries.some(item => item.parent === parent && item.name.toLowerCase() === name.toLowerCase())) {
      return `“${name}” já existe nesta pasta.`
    }
    const entry: Entry = kind === 'file'
      ? { id: uid(), kind, name, parent, content, baseline: content }
      : { id: uid(), kind, name, parent, open: true }
   setState(current => ({
     activeId: entry.kind === 'file' ? entry.id : current.activeId,
     openIds: entry.kind === 'file' ? [...current.openIds, entry.id] : current.openIds,
     entries: [...current.entries.map(item => item.id === parent && item.kind === 'folder' ? { ...item, open: true } : item), entry],
   }))
    select(entry.id)
    if (entry.kind === 'file') load(entry)
    return null
  }

  function rename(id: string, raw: string): string | null {
    const target = entries.find(item => item.id === id)
    if (!target) return null
    if (!clean(raw)) return 'Digite um nome.'
    const name = target.kind === 'file' ? phpName(raw) : clean(raw)
    if (entries.some(item => item.id !== id && item.parent === target.parent && item.name.toLowerCase() === name.toLowerCase())) {
      return `“${name}” já existe nesta pasta.`
    }
    setState(current => ({ ...current, entries: current.entries.map(item => item.id === id ? { ...item, name } : item) }))
    if (id === activeId) renameActive(name)
    return null
  }

  function remove(id: string) {
    const target = entries.find(item => item.id === id)
    if (!target) return
    const message = target.kind === 'folder' ? `Excluir a pasta “${target.name}” e tudo o que há nela?` : `Excluir “${target.name}”?`
    if (!window.confirm(message)) return
    const doomed = new Set([id])
    for (let grew = true; grew;) {
      grew = false
      for (const item of entries) {
        if (item.parent && doomed.has(item.parent) && !doomed.has(item.id)) { doomed.add(item.id); grew = true }
      }
    }
    const remaining = entries.filter(item => !doomed.has(item.id))
    const files = remaining.filter(isFile)
    const kept = openIds.filter(item => !doomed.has(item))
    const current = files.find(file => file.id === activeId)
    const next = current ?? files.find(file => file.id === kept[kept.length - 1]) ?? files[0] ?? blank()
    if (!current) load(next)
    const nextOpenIds = remaining.includes(next) && (current || kept.includes(next.id)) ? kept : [next.id]
    setState({
      entries: remaining.includes(next) ? remaining : [...remaining, next],
      activeId: next.id,
      openIds: nextOpenIds,
    })
    select(null)
  }

  return { entries, activeId, openIds, selectedId, select, open, toggle, expand, close, create, rename, remove }
}