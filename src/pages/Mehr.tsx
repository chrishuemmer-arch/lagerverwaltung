import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, vergleiche } from '../db'
import { useStammdaten } from '../lib/hooks'
import { alteDatenAufGeraet, altesBackupLesen, exportieren, inLagerUebernehmen } from '../lib/backup'
import { lagerAnlegen, lagerLoeschen, lagerUmbenennen, profilAendern, profilLoeschen } from '../lib/ops'
import { setAktuellesLager } from '../lib/aktuell'
import { abmelden, cacheLeeren, synchronisieren } from '../lib/sync'
import { supabase } from '../lib/supabase'
import { Verlauf } from './EintragDetail'

export default function Mehr() {
  const s = useStammdaten()
  const verlauf = useLiveQuery(() => db.bewegungen.orderBy('zeit').reverse().limit(50).toArray())
  const altAufGeraet = useLiveQuery(() => alteDatenAufGeraet().catch(() => undefined))
  const eintraegeProLager = useLiveQuery(async () => {
    const alle = await db.eintraege.toArray()
    const m = new Map<number, number>()
    for (const e of alle) {
      const ort = await db.orte.get(e.ortId)
      if (ort) m.set(ort.lagerId, (m.get(ort.lagerId) ?? 0) + 1)
    }
    return m
  })
  const datei = useRef<HTMLInputElement>(null)
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string }>()
  const [laeuft, setLaeuft] = useState(false)
  const [nurHier, setNurHier] = useState(true)
  const [syncLaeuft, setSyncLaeuft] = useState(false)
  useEffect(() => setMeldung(undefined), [s?.aktuell?.id])
  if (!s || !verlauf || !s.ich || !eintraegeProLager) return null
  const ich = s.ich

  async function uebernehmen(quelle: () => Promise<Parameters<typeof inLagerUebernehmen>[1]>) {
    if (!s?.aktuell || laeuft) return
    if (!confirm(`Alte Daten in „${s.aktuell.name}“ übernehmen?`)) return
    setLaeuft(true)
    setMeldung(undefined)
    try {
      const r = await inLagerUebernehmen(s.aktuell.id, await quelle())
      setMeldung({ ok: true, text: `${r.eintraege} Einträge übernommen ✓${r.uebersprungen.length ? ` – übersprungen (Seriennummer schon vorhanden): ${r.uebersprungen.join(', ')}` : ''}` })
    } catch (e) {
      setMeldung({ ok: false, text: (e as Error).message })
    } finally {
      setLaeuft(false)
    }
  }

  const liste = nurHier && s.aktuell
    ? verlauf.filter((b) => [b.vonOrtId, b.nachOrtId].some((o) => o != null && s.ort.get(o)?.lagerId === s.aktuell!.id))
    : verlauf
  const profile = [...s.profil.values()].sort((a, b) => Number(a.freigegeben) - Number(b.freigegeben) || vergleiche(a.name, b.name))

  return (
    <>
      <h1>Mehr</h1>
      <nav className="menue">
        <Link to="/orte">Orte &amp; Plätze</Link>
        <Link to="/artikel">Artikel &amp; Kofferraum-Mindestmengen</Link>
        <Link to="/etiketten">QR-Etiketten drucken</Link>
        <Link to="/berichte">Berichte &amp; Export</Link>
      </nav>

      <section className="karte formular">
        <h2>Lager</h2>
        <ul className="liste">
          {[...s.lager].sort((a, b) => vergleiche(a.name, b.name)).map((l) => {
            const eintraege = eintraegeProLager.get(l.id) ?? 0
            return (
              <li key={l.id} className="eintrag">
                <div>
                  <strong>{l.name}</strong>
                  <small>verantwortlich: {(l.verantwortlich && s.profil.get(l.verantwortlich)?.name) || '–'} · {eintraege} Einträge</small>
                </div>
                {(l.verantwortlich === ich.id || ich.admin) && (
                  <div className="zeile eng">
                    <button type="button" onClick={async () => { const n = prompt('Name', l.name)?.trim(); if (n) await lagerUmbenennen(l.id, n) }}>Umbenennen</button>
                    {ich.admin && eintraege === 0 && (
                      <button type="button" className="gefahr" onClick={async () => {
                        if (confirm(`„${l.name}" wirklich löschen?`)) {
                          await lagerLoeschen(l.id)
                          if (s.aktuell?.id === l.id) setAktuellesLager(undefined)
                        }
                      }}>Löschen</button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={async () => { const n = prompt('Name des neuen Lagers')?.trim(); if (n) setAktuellesLager(await lagerAnlegen(n)) }}>+ Neues Lager</button>
      </section>

      {ich.admin && (
        <section className="karte formular">
          <h2>Kollegen</h2>
          <p className="hinweis">Neue Kollegen registrieren sich selbst unter dem App-Link und erscheinen dann hier. Erst nach „Freischalten“ sehen sie etwas.</p>
          <ul className="liste">
            {profile.map((p) => (
              <li key={p.id} className="eintrag">
                <div>
                  <strong>{p.name}</strong>
                  <small>{p.freigegeben ? (p.admin ? 'Admin' : 'freigeschaltet') : 'wartet auf Freischaltung'}{p.lagerId && s.lagerMap.get(p.lagerId) ? ` · ${s.lagerMap.get(p.lagerId)!.name}` : ''}</small>
                </div>
                {p.id !== ich.id && (
                  <div className="zeile eng">
                    <select value={p.lagerId ?? ''} onChange={async (e) => {
                      try {
                        await profilAendern(p.id, { lagerId: Number(e.target.value) || null })
                      } catch (err) {
                        alert(`Fehler: ${(err as Error).message}`)
                      }
                    }}>
                      <option value="">kein Lager</option>
                      {[...s.lager].sort((a, b) => vergleiche(a.name, b.name)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                    <button type="button" onClick={() => profilAendern(p.id, { freigegeben: !p.freigegeben })}>
                      {p.freigegeben ? 'Sperren' : 'Freischalten'}
                    </button>
                    <button type="button" className="gefahr" onClick={async () => {
                      if (confirm(`„${p.name}" wirklich löschen? Dies kann nicht rückgängig gemacht werden.`)) {
                        await profilLoeschen(p.id)
                      }
                    }}>Löschen</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="karte formular">
        <h2>Daten</h2>
        <p className="hinweis">Alle Daten liegen zentral und werden automatisch gesichert. Hier kannst du sie zusätzlich als Datei exportieren oder Daten der alten Handy-Version übernehmen.</p>
        <button type="button" onClick={exportieren}>Alles exportieren (JSON)</button>
        <button type="button" disabled={syncLaeuft} onClick={async () => {
          setSyncLaeuft(true)
          try {
            await cacheLeeren()
            await synchronisieren()
            setMeldung({ ok: true, text: 'Cache geleert und Daten neu geladen ✓' })
          } catch (e) {
            setMeldung({ ok: false, text: (e as Error).message })
          } finally {
            setSyncLaeuft(false)
          }
        }}>{syncLaeuft ? 'Lädt...' : 'Cache leeren & neu synchronisieren'}</button>
        {s.aktuell && (
          <>
            {altAufGeraet && (
              <button type="button" className="primaer" disabled={laeuft} onClick={() => uebernehmen(async () => altAufGeraet)}>
                Alte Daten von diesem Handy nach „{s.aktuell.name}“ übernehmen
              </button>
            )}
            <button type="button" disabled={laeuft} onClick={() => datei.current?.click()}>Altes Backup nach „{s.aktuell.name}“ übernehmen…</button>
            <input ref={datei} type="file" accept="application/json,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) uebernehmen(() => altesBackupLesen(f))
            }} />
          </>
        )}
        {meldung && <p className={meldung.ok ? 'ok' : 'fehler'}>{meldung.text}</p>}
      </section>

      <section className="karte formular">
        <h2>Konto</h2>
        <label>Dein Name<input defaultValue={ich.name} onBlur={(e) => e.target.value.trim() && e.target.value !== ich.name && profilAendern(ich.id, { name: e.target.value.trim() })} /></label>
        <label>
          Dein Lager (Heimatlager)
          <select value={ich.lagerId ?? ''} onChange={async (e) => {
            try {
              await profilAendern(ich.id, { lagerId: Number(e.target.value) || null })
            } catch (err) {
              alert(`Fehler: ${(err as Error).message}`)
            }
          }}>
            <option value="">– kein Lager –</option>
            {[...s.lager].sort((a, b) => vergleiche(a.name, b.name)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <p className="hinweis">In deinem Lager kannst du alles ändern. In fremden Lagern kannst du nur einlagern (z. B. Retouren).</p>
        <button type="button" onClick={abmelden}>Abmelden</button>
      </section>

      <section className="karte formular">
        <h2>Passwort ändern</h2>
        <PasswortAendern />
      </section>

      <h2>Letzte Bewegungen</h2>
      {s.aktuell && <label className="check"><input type="checkbox" checked={nurHier} onChange={(e) => setNurHier(e.target.checked)} /> Nur {s.aktuell.name}</label>}
      <Verlauf s={s} liste={liste} />

      <section className="ueber">
        <strong>FeliStore</strong>
        <small>Lagerverwaltung von Feline Systems Ltd.</small>
      </section>
    </>
  )
}

function PasswortAendern() {
  const [altesPasswort, setAltesPasswort] = useState('')
  const [neuesPasswort, setNeuesPasswort] = useState('')
  const [passwortBestaetigung, setPasswortBestaetigung] = useState('')
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string }>()
  const [laeuft, setLaeuft] = useState(false)

  async function aendern(ev: FormEvent) {
    ev.preventDefault()
    setMeldung(undefined)

    if (neuesPasswort !== passwortBestaetigung) {
      setMeldung({ ok: false, text: 'Neue Passwörter stimmen nicht überein' })
      return
    }

    if (neuesPasswort.length < 6) {
      setMeldung({ ok: false, text: 'Passwort muss mindestens 6 Zeichen lang sein' })
      return
    }

    setLaeuft(true)
    try {
      // Zuerst altes Passwort verifizieren
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: (await supabase.auth.getUser()).data.user?.email ?? '',
        password: altesPasswort
      })

      if (loginError) {
        setMeldung({ ok: false, text: 'Altes Passwort ist falsch' })
        return
      }

      // Dann neues Passwort setzen
      const { error } = await supabase.auth.updateUser({ password: neuesPasswort })
      if (error) {
        setMeldung({ ok: false, text: error.message })
      } else {
        setMeldung({ ok: true, text: 'Passwort erfolgreich geändert ✓' })
        setAltesPasswort('')
        setNeuesPasswort('')
        setPasswortBestaetigung('')
      }
    } finally {
      setLaeuft(false)
    }
  }

  return (
    <form onSubmit={aendern} className="formular">
      <label>Altes Passwort<input type="password" value={altesPasswort} onChange={(e) => setAltesPasswort(e.target.value)} required autoComplete="current-password" /></label>
      <label>Neues Passwort<input type="password" value={neuesPasswort} onChange={(e) => setNeuesPasswort(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
      <label>Neues Passwort bestätigen<input type="password" value={passwortBestaetigung} onChange={(e) => setPasswortBestaetigung(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
      {meldung && <p className={meldung.ok ? 'ok' : 'fehler'}>{meldung.text}</p>}
      <button type="submit" className="primaer" disabled={laeuft}>{laeuft ? 'Ändert...' : 'Passwort ändern'}</button>
    </form>
  )
}
