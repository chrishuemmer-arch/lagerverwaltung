import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, vergleiche, type Artikel } from '../db'
import { sollMenge, useStammdaten } from '../lib/hooks'
import { artikelAnlegen, artikelBearbeiten, artikelLoeschen, sollSetzen } from '../lib/ops'
import { synchronisieren } from '../lib/sync'
import EintragZeile from '../components/EintragZeile'
import Paginierung from '../components/Paginierung'

export function ArtikelListe() {
  const s = useStammdaten()
  const summen = useLiveQuery(async () => {
    const m = new Map<number, number>()
    const eintraege = await db.eintraege.toArray()
    for (const e of eintraege) {
      const ort = await db.orte.get(e.ortId)
      if (ort && s?.aktuell && ort.lagerId === s.aktuell.id) {
        m.set(e.artikelId, (m.get(e.artikelId) ?? 0) + e.menge)
      }
    }
    return m
  }, [s?.aktuell?.id])
  const [suche, setSuche] = useState('')
  const [seite, setSeite] = useState(1)
  const [proSeite, setProSeite] = useState(50)
  const [kategorieFilter, setKategorieFilter] = useState<string>()
  const [neuName, setNeuName] = useState('')
  const [neuKategorie, setNeuKategorie] = useState('')
  const [neuMitSN, setNeuMitSN] = useState(true)
  const [neuProjektId, setNeuProjektId] = useState<number>()
  const [laeuft, setLaeuft] = useState(false)
  if (!s || !summen) return null
  const kategorien = [...new Set(s.artikel.map((x) => x.kategorie).filter(Boolean))] as string[]
  const q = suche.toLowerCase()
  const alle = s.artikel.filter((a) => {
    if (kategorieFilter && a.kategorie !== kategorieFilter) return false
    if (!q) return true
    return a.name.toLowerCase().includes(q) || a.kategorie?.toLowerCase().includes(q)
  })
    .filter((a) => (summen.get(a.id) ?? 0) > 0)
    .sort((a, b) => vergleiche(a.kategorie ?? '', b.kategorie ?? '') || vergleiche(a.name, b.name))
  const start = (seite - 1) * proSeite
  const ende = start + proSeite
  const liste = alle.slice(start, ende)

  async function neuArtikel() {
    if (!neuName.trim()) return
    setLaeuft(true)
    try {
      const id = await artikelAnlegen({
        name: neuName.trim(),
        kategorie: neuKategorie.trim() || undefined,
        mitSeriennummer: neuMitSN,
      })
      if (neuProjektId != null) {
        await artikelBearbeiten(id, { name: neuName.trim(), kategorie: neuKategorie.trim() || undefined, mitSeriennummer: neuMitSN, projektId: neuProjektId })
      }
      setNeuName('')
      setNeuKategorie('')
      setNeuProjektId(undefined)
    } finally {
      setLaeuft(false)
    }
  }

  return (
    <>
      <h1>Artikel</h1>
      {!s.aktuell && <p className="leer">Wähle oben ein Lager, um Artikel anzuzeigen.</p>}
      {s.aktuell && (
        <>
          <div className="formular karte" style={{ marginBottom: '12px' }}>
            <h2>Neuer Artikel</h2>
            <label>Name<input value={neuName} onChange={(e) => setNeuName(e.target.value)} placeholder="z. B. Samsung 870 EVO 1TB" /></label>
            <label>
              Kategorie
              <input value={neuKategorie} onChange={(e) => setNeuKategorie(e.target.value)} list="kat" placeholder="z. B. SSD, RAM, Kabel" />
              <datalist id="kat">{kategorien.map((k) => <option key={k} value={k} />)}</datalist>
            </label>
            <label>
              Projekt
              <select value={neuProjektId ?? ''} onChange={(e) => setNeuProjektId(Number(e.target.value) || undefined)}>
                <option value="">– kein Projekt –</option>
                {s.projekte.filter((p) => !p.archiviert).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={neuMitSN} onChange={(e) => setNeuMitSN(e.target.checked)} />
              Hat Seriennummern (jedes Stück einzeln erfassen)
            </label>
            <button type="button" className="primaer" onClick={neuArtikel} disabled={laeuft || !neuName.trim()}>
              {laeuft ? 'Speichert...' : 'Artikel anlegen'}
            </button>
          </div>
          <input type="search" placeholder="Suchen…" value={suche} onChange={(e) => { setSuche(e.target.value); setSeite(1) }} />
          <div className="zeile" style={{ marginTop: '8px' }}>
            <label style={{ flex: 1 }}>
              Kategorie
              <select value={kategorieFilter ?? ''} onChange={(e) => { setKategorieFilter(e.target.value || undefined); setSeite(1) }}>
                <option value="">Alle Kategorien</option>
                {kategorien.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          <Paginierung
            gesamt={alle.length}
            proSeite={proSeite}
            aufSeite={seite}
            onSeite={setSeite}
            onProSeite={setProSeite}
            speicherKey="artikelProSeite"
          />
          <ul className="liste">
            {liste.map((a) => (
              <li key={a.id}>
                <Link to={`/artikel/${a.id}`} className="eintrag">
                  <div>
                    <strong>{a.name}</strong>
                    <small>{a.kategorie ?? 'ohne Kategorie'} · {summen.get(a.id) ?? 0} Stk.{a.mitSeriennummer ? ' · mit SN' : ''}</small>
                  </div>
                  {sollMenge(s, a.id) > 0 && <span className="tag">Kofferraum ≥ {sollMenge(s, a.id)}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {!alle.length && <p className="leer">In „{s.aktuell.name}" sind noch keine Artikel vorhanden. <Link to="/einlagern">Einlagern</Link>.</p>}
        </>
      )}
    </>
  )
}

export function ArtikelDetail() {
  const id = Number(useParams().id)
  const s = useStammdaten()
  const eintraege = useLiveQuery(() => db.eintraege.where('artikelId').equals(id).toArray(), [id])
  const navigate = useNavigate()
  const [gespeichert, setGespeichert] = useState(false)
  const [laedt, setLaedt] = useState(false)
  if (!s || !eintraege) return null
  const a = s.art.get(id)
  if (!a) return <p className="leer">Artikel nicht gefunden.</p>
  const kategorien = [...new Set(s.artikel.map((x) => x.kategorie).filter(Boolean))] as string[]

  async function aendern(felder: Partial<Artikel>) {
    const a = s!.art.get(id)!
    await artikelBearbeiten(id, {
      name: felder.name ?? a.name,
      kategorie: felder.kategorie ?? a.kategorie,
      mitSeriennummer: felder.mitSeriennummer ?? a.mitSeriennummer,
      projektId: felder.projektId ?? a.projektId,
    })
    setGespeichert(true)
    setTimeout(() => setGespeichert(false), 1200)
  }

  async function neuLaden() {
    setLaedt(true)
    try {
      await synchronisieren()
    } finally {
      setLaedt(false)
    }
  }

  return (
    <>
      <h1>{a.name}</h1>
      <div className="zeile" style={{ marginBottom: '12px' }}>
        <button type="button" onClick={neuLaden} disabled={laedt} style={{ width: '100%' }}>
          {laedt ? 'Lädt...' : 'Daten neu laden'}
        </button>
      </div>
      <div className="formular karte">
        <label>Name<input defaultValue={a.name} onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && aendern({ name: e.target.value.trim() })} /></label>
        <label>
          Kategorie
          <input defaultValue={a.kategorie} list="kat" onBlur={(e) => e.target.value !== (a.kategorie ?? '') && aendern({ kategorie: e.target.value.trim() || undefined })} />
          <datalist id="kat">{kategorien.map((k) => <option key={k} value={k} />)}</datalist>
        </label>
        <label>
          Projekt
          <select value={a.projektId ?? ''} onChange={(e) => aendern({ projektId: Number(e.target.value) || undefined })}>
            <option value="">– kein Projekt –</option>
            {s.projekte.filter((p) => !p.archiviert || p.id === a.projektId).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        {s.ich?.admin && (
          <>
            <label>
              Mindestmenge im Kofferraum
              <input key={s.aktuell?.id} type="number" min={0} defaultValue={sollMenge(s, id, 'kofferraum')} onBlur={async (e) => {
                const m = Math.max(0, Math.floor(Number(e.target.value)) || 0)
                if (m === sollMenge(s, id, 'kofferraum')) return
                await sollSetzen(id, m, 'kofferraum')
                setGespeichert(true)
                setTimeout(() => setGespeichert(false), 1200)
              }} />
            </label>
            <label>
              Mindestmenge im Lager
              <input key={s.aktuell?.id} type="number" min={0} defaultValue={sollMenge(s, id, 'lager')} onBlur={async (e) => {
                const m = Math.max(0, Math.floor(Number(e.target.value)) || 0)
                if (m === sollMenge(s, id, 'lager')) return
                await sollSetzen(id, m, 'lager')
                setGespeichert(true)
                setTimeout(() => setGespeichert(false), 1200)
              }} />
            </label>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={a.mitSeriennummer} onChange={(e) => aendern({ mitSeriennummer: e.target.checked })} />
          Hat Seriennummern
        </label>
        {gespeichert && <p className="ok">Gespeichert ✓</p>}
      </div>
      <p><Link to={`/einlagern?artikel=${id}`}>+ Einlagern</Link></p>
      <h2>Bestand ({eintraege.reduce((n, e) => n + e.menge, 0)} Stk.)</h2>
      <ul className="liste">{eintraege.map((e) => <EintragZeile key={e.id} s={s} e={e} />)}</ul>
      <button type="button" className="gefahr" onClick={async () => {
        const stk = eintraege.reduce((n, e) => n + e.menge, 0)
        const frage = stk
          ? `„${a.name}“ komplett löschen? Damit werden auch ${stk} Stk. aus dem Bestand aller Lager und der Verlauf gelöscht.`
          : `„${a.name}“ löschen?`
        if (!confirm(frage)) return
        await artikelLoeschen(id)
        navigate('/artikel', { replace: true })
      }}>Artikel löschen</button>
    </>
  )
}
