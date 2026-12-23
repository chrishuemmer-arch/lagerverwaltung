import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, vergleiche, type Eintrag } from '../db'
import { darfLager, kofferraumVon, ortText, useStammdaten } from '../lib/hooks'
import { umlagern } from '../lib/ops'
import EintragZeile from '../components/EintragZeile'
import Paginierung from '../components/Paginierung'

export default function Kofferraum() {
  const s = useStammdaten()
  const eintraege = useLiveQuery(() => db.eintraege.toArray())
  const [laeuft, setLaeuft] = useState(false)
  const [seite, setSeite] = useState(1)
  const [proSeite, setProSeite] = useState(50)
  const sperre = useRef(false)
  if (!s || !eintraege) return null
  if (!s.aktuell) return <p className="leer">Wähle oben ein Lager.</p>
  const lagerId = s.aktuell.id
  const darf = darfLager(s, lagerId)
  const kIds = new Set(s.orte.filter((o) => o.lagerId === lagerId && o.typ === 'kofferraum').map((o) => o.id))
  const lagerOrte = new Set(s.orte.filter((o) => o.lagerId === lagerId && o.typ !== 'kofferraum').map((o) => o.id))
  const kofferraum = kofferraumVon(s, lagerId)
  if (!kofferraum) return <p className="leer">In „{s.aktuell.name}“ gibt es keinen Ort vom Typ „Kofferraum“. <Link to="/orte">Orte verwalten</Link></p>

  const soll = s.soll.filter((x) => x.artikelId && s.art.has(x.artikelId))
    .map((x) => ({ a: s.art.get(x.artikelId)!, min: x.menge, typ: x.typ })).sort((x, y) => vergleiche(x.a.name, y.a.name))
  const zeilen = soll.map(({ a, min, typ }) => {
    const ist = typ === 'kofferraum'
      ? eintraege.filter((e) => e.artikelId === a.id && kIds.has(e.ortId)).reduce((n, e) => n + e.menge, 0)
      : eintraege.filter((e) => e.artikelId === a.id && lagerOrte.has(e.ortId)).reduce((n, e) => n + e.menge, 0)
    const nachschub = typ === 'kofferraum'
      ? eintraege.filter((e) => e.artikelId === a.id && lagerOrte.has(e.ortId))
      : []
    const woanders = eintraege.filter((e) => e.artikelId === a.id && !kIds.has(e.ortId) && !lagerOrte.has(e.ortId))
    return { a, min, ist, fehlt: Math.max(0, min - ist), nachschub, woanders, typ }
  })
  const fehlend = zeilen.filter((z) => z.fehlt > 0)
  const imKofferraum = eintraege.filter((e) => kIds.has(e.ortId))
    .sort((a, b) => vergleiche(s.art.get(a.artikelId)?.name ?? '', s.art.get(b.artikelId)?.name ?? ''))
  const start = (seite - 1) * proSeite
  const ende = start + proSeite
  const seiteListe = imKofferraum.slice(start, ende)

  async function einpacken(e: Eintrag, menge: number) {
    if (sperre.current) return
    sperre.current = true
    setLaeuft(true)
    try {
      await umlagern(e.id, menge, { ortId: kofferraum!.id, projektId: e.projektId }, 'Kofferraum aufgefüllt')
    } finally {
      sperre.current = false
      setLaeuft(false)
    }
  }

  return (
    <>
      <h1>Kofferraum</h1>
      <p className="hinweis">{s.aktuell.name}</p>
      {soll.length === 0 ? (
        <p className="leer">Noch keine Mindestmengen festgelegt. Öffne einen <Link to="/artikel">Artikel</Link> und trag ein, wie viele davon immer im Kofferraum sein sollen.</p>
      ) : fehlend.length === 0 ? (
        <p className="ok gross-text">Alles da ✓</p>
      ) : (
        <p className="fehler gross-text">{fehlend.length} {fehlend.length === 1 ? 'Artikel fehlt' : 'Artikel fehlen'}</p>
      )}
      <h2>Mindestbestände</h2>
      <ul className="liste">
        {zeilen.map(({ a, min, ist, fehlt, nachschub, woanders, typ }) => (
          <li key={`${a.id}-${typ}`} className={fehlt ? 'karte fehlt' : 'karte'}>
            <div className="eintrag">
              <div>
                <Link to={`/artikel/${a.id}`}><strong>{a.name}</strong></Link>
                <small>{typ === 'kofferraum' ? 'Kofferraum' : 'Lager'}: {ist} von {min}</small>
              </div>
              <span className={fehlt ? 'tag rot' : 'tag gruen'}>{fehlt ? `−${fehlt}` : 'OK'}</span>
            </div>
            {fehlt > 0 && typ === 'kofferraum' && (darf ? (nachschub.length ? (
              <ul className="nachschub">
                {nachschub.map((e) => (
                  <li key={e.id}>
                    <span>{ortText(s, e)} {e.seriennummer ? <code>{e.seriennummer}</code> : `(${e.menge} Stk.)`}</span>
                    <button type="button" disabled={laeuft} onClick={() => einpacken(e, Math.min(fehlt, e.menge))}>
                      {e.seriennummer ? 'Eingepackt' : `${Math.min(fehlt, e.menge)} eingepackt`}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="hinweis">{woanders.length ? `Nicht in diesem Lager, aber in: ${[...new Set(woanders.map((e) => ortText(s, e).split(' · ')[0]))].join(', ')}` : 'Kein Nachschub im Lager – nachkaufen!'}</p>) : <p className="hinweis">Nur Lesezugriff – in diesem Lager kannst du nur einlagern.</p>)}
          </li>
        ))}
      </ul>
      <h2>Aktuell im Kofferraum</h2>
      {imKofferraum.length ? (
        <>
          <Paginierung
            gesamt={imKofferraum.length}
            proSeite={proSeite}
            aufSeite={seite}
            onSeite={setSeite}
            onProSeite={setProSeite}
            speicherKey="kofferraumProSeite"
          />
          <ul className="liste">{seiteListe.map((e) => <EintragZeile key={e.id} s={s} e={e} />)}</ul>
        </>
      ) : <p className="hinweis">Leer.</p>}
    </>
  )
}
