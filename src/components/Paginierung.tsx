import { useEffect, useState } from 'react'

interface Props {
  gesamt: number
  proSeite: number
  aufSeite: number
  onSeite: (seite: number) => void
  onProSeite: (proSeite: number) => void
  speicherKey?: string
}

export default function Paginierung({ gesamt, proSeite, aufSeite, onSeite, onProSeite, speicherKey }: Props) {
  const [proSeiteLocal, setProSeiteLocal] = useState(proSeite)
  const anzahlSeiten = Math.ceil(gesamt / proSeiteLocal)

  useEffect(() => {
    if (speicherKey) {
      const gespeichert = localStorage.getItem(speicherKey)
      if (gespeichert) {
        setProSeiteLocal(Number(gespeichert))
      }
    }
  }, [speicherKey])

  useEffect(() => {
    onProSeite(proSeiteLocal)
  }, [proSeiteLocal, onProSeite])

  const handleProSeite = (v: number) => {
    setProSeiteLocal(v)
    if (speicherKey) {
      localStorage.setItem(speicherKey, String(v))
    }
    onSeite(1)
  }

  if (gesamt === 0) return null

  return (
    <div className="zeile" style={{ marginTop: '12px', alignItems: 'center' }}>
      <label style={{ flex: 'none', width: 'auto', margin: 0 }}>
        Pro Seite
        <select value={proSeiteLocal} onChange={(e) => handleProSeite(Number(e.target.value))}>
          <option value={10}>10</option>
          <option value={25}>25</option>
          <option value={50}>50</option>
        </select>
      </label>
      <p className="hinweis" style={{ flex: 1, margin: 0, textAlign: 'center' }}>
        {gesamt} Einträge · Seite {aufSeite} von {anzahlSeiten}
      </p>
      {anzahlSeiten > 1 && (
        <div className="zeile" style={{ flex: 'none', margin: 0 }}>
          <button type="button" onClick={() => onSeite(aufSeite - 1)} disabled={aufSeite === 1}>← Zurück</button>
          <button type="button" onClick={() => onSeite(aufSeite + 1)} disabled={aufSeite === anzahlSeiten}>Weiter →</button>
        </div>
      )}
    </div>
  )
}
