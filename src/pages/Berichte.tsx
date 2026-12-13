import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, platzCode, vergleiche } from '../db'
import { useStammdaten, ortText } from '../lib/hooks'
import Paginierung from '../components/Paginierung'

export default function Berichte() {
  const s = useStammdaten()
  const eintraege = useLiveQuery(() => db.eintraege.toArray())
  const [projektId, setProjektId] = useState<number | undefined>(undefined)
  const [datum, setDatum] = useState<string>(new Date().toISOString().split('T')[0])
  const [seite, setSeite] = useState(1)
  const [proSeite, setProSeite] = useState(50)

  const liste = useMemo(() => {
    if (!s || !eintraege) return []
    return eintraege
      .filter((e) => !projektId || e.projektId === projektId)
      .sort((a, b) => {
        const artA = s.art.get(a.artikelId)?.name ?? ''
        const artB = s.art.get(b.artikelId)?.name ?? ''
        return vergleiche(artA, artB)
      })
  }, [s, eintraege, projektId])

  const summe = liste.reduce((n, e) => n + e.menge, 0)
  const start = (seite - 1) * proSeite
  const ende = start + proSeite
  const seiteListe = liste.slice(start, ende)

  function exportCsv() {
    if (!s || liste.length === 0) return

    const projektName = projektId ? s.projekt.get(projektId)?.name ?? 'Alle Projekte' : 'Alle Projekte'
    const datumFormatted = new Date(datum).toLocaleDateString('de-DE')

    const headers = ['Artikel', 'Kategorie', 'Menge', 'Ort', 'Platz', 'Seriennummer', 'Notiz', 'Projekt']
    const rows = liste.map((e) => {
      const art = s.art.get(e.artikelId)
      const p = e.platzId != null ? s.platz.get(e.platzId) : undefined
      const ort = s.ort.get(e.ortId)
      const ortName = ort ? `${s.lagerMap.get(ort.lagerId)?.name ?? '?'} · ${ort.name}` : '?'
      const platzName = p ? platzCode(p) : ''
      const projName = e.projektId != null ? s.projekt.get(e.projektId)?.name ?? '' : ''

      return [
        art?.name ?? '?',
        art?.kategorie ?? '',
        e.menge.toString(),
        ortName,
        platzName,
        e.seriennummer ?? '',
        e.notiz ?? '',
        projName,
      ]
    })

    const csvContent = [
      `Lagerbestand - ${projektName}`,
      `Stand: ${datumFormatted}`,
      '',
      headers.join(';'),
      ...rows.map((row) => row.join(';')),
    ].join('\n')

    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `lagerbestand-${projektName.replace(/\s+/g, '-').toLowerCase()}-${datum}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (!s || !eintraege) return null

  return (
    <>
      <h1>Berichte</h1>

      <section className="karte formular">
        <h2>Lagerbestand exportieren</h2>
        <p className="hinweis">
          Exportiere den aktuellen Lagerbestand eines Projekts als CSV-Datei.
          Die Datei kann direkt in Excel geöffnet werden.
        </p>

        <div className="zeile">
          <label>
            Projekt
            <select value={projektId ?? ''} onChange={(e) => setProjektId(Number(e.target.value) || undefined)}>
              <option value="">Alle Projekte</option>
              {s.projekte.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>

          <label>
            Stand vom
            <input
              type="date"
              value={datum}
              onChange={(e) => setDatum(e.target.value)}
            />
          </label>
        </div>

        <p className="hinweis">
          {liste.length} Einträge · {summe} Stück
        </p>

        <button
          type="button"
          className="primaer gross"
          onClick={exportCsv}
          disabled={liste.length === 0}
        >
          CSV exportieren
        </button>
      </section>

      <h2>Vorschau</h2>
      <Paginierung
        gesamt={liste.length}
        proSeite={proSeite}
        aufSeite={seite}
        onSeite={setSeite}
        onProSeite={setProSeite}
        speicherKey="berichteProSeite"
      />
      <ul className="liste">
        {seiteListe.map((e) => {
          const art = s.art.get(e.artikelId)
          const p = e.platzId != null ? s.platz.get(e.platzId) : undefined
          const proj = e.projektId != null ? s.projekt.get(e.projektId) : undefined
          return (
            <li key={e.id} className="eintrag">
              <div>
                <strong>{art?.name ?? '?'}</strong>
                <small>
                  {e.menge} Stück
                  {p && ` · ${ortText(s, e)}`}
                  {e.seriennummer && ` · SN: ${e.seriennummer}`}
                  {proj && ` · ${proj.name}`}
                </small>
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
