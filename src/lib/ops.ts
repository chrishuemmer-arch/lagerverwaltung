import type { OrtTyp } from '../db'
import { pruefe, supabase } from './supabase'
import { synchronisieren } from './sync'

interface Ziel {
  ortId: number
  platzId?: number
  projektId?: number
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = pruefe(await supabase.rpc(fn, args))
  await synchronisieren()
  return r as T
}

async function finished(r: { error: { message: string } | null }) {
  pruefe({ data: null, error: r.error })
  await synchronisieren()
}

export const einlagern = (d: { artikelId: number; menge: number; seriennummer?: string; notiz?: string } & Ziel) =>
  rpc<number>('einlagern', {
    p_artikel: d.artikelId, p_ort: d.ortId, p_menge: d.menge, p_seriennummer: d.seriennummer ?? null,
    p_platz: d.platzId ?? null, p_projekt: d.projektId ?? null, p_notiz: d.notiz || null,
  })

export const entnehmen = (eintragId: number, menge: number, notiz?: string) =>
  rpc('entnehmen', { p_eintrag: eintragId, p_menge: menge, p_notiz: notiz || null })

export const umlagern = (eintragId: number, menge: number, ziel: Ziel, notiz?: string) =>
  rpc('umlagern', { p_eintrag: eintragId, p_menge: menge, p_ort: ziel.ortId, p_platz: ziel.platzId ?? null, p_notiz: notiz || null })

export const korrigieren = (eintragId: number, neueMenge: number, notiz?: string) =>
  rpc('korrektur', { p_eintrag: eintragId, p_menge: neueMenge, p_notiz: notiz || null })

export const artikelAnlegen = async (a: { name: string; mitSeriennummer: boolean; kategorie?: string; projektId?: number }) => {
  const r = pruefe(await supabase.from('artikel').insert({
    name: a.name, kategorie: a.kategorie || null, mit_seriennummer: a.mitSeriennummer, projekt_id: a.projektId ?? null,
  }).select('id').single())
  return r.id as number
}

export const artikelBearbeiten = async (id: number, a: { name: string; mitSeriennummer: boolean; kategorie?: string; projektId?: number }) =>
  finished(await supabase.from('artikel').update({
    name: a.name, kategorie: a.kategorie || null, mit_seriennummer: a.mitSeriennummer, projekt_id: a.projektId ?? null,
  }).eq('id', id))

export const artikelLoeschen = async (id: number) => finished(await supabase.from('artikel').delete().eq('id', id))

export const sollSetzen = async (artikelId: number, menge: number, typ: 'kofferraum' | 'lager' = 'kofferraum') => {
  return finished(menge > 0
    ? await supabase.from('kofferraum_soll').upsert({ artikel_id: artikelId, menge, typ })
    : await supabase.from('kofferraum_soll').delete().eq('artikel_id', artikelId).eq('typ', typ))
}

export const eintragNotiz = async (id: number, notiz?: string) =>
  finished(await supabase.from('eintraege').update({ notiz: notiz || null, geaendert: new Date().toISOString() }).eq('id', id))

export const ortAnlegen = async (lagerId: number, name: string, typ: OrtTyp) =>
  finished(await supabase.from('orte').insert({ lager_id: lagerId, name, typ }))
export const ortUmbenennen = async (id: number, name: string) => finished(await supabase.from('orte').update({ name }).eq('id', id))
export const ortLoeschen = async (id: number) => finished(await supabase.from('orte').delete().eq('id', id))

export const platzAnlegen = async (ortId: number, regal: string, nummer: string, notiz?: string) =>
  finished(await supabase.from('plaetze').insert({ ort_id: ortId, regal, nummer, notiz: notiz || null }))
export const platzBearbeiten = async (id: number, regal: string, nummer: string, notiz?: string) =>
  finished(await supabase.from('plaetze').update({ regal, nummer, notiz: notiz || null }).eq('id', id))
export const platzLoeschen = async (id: number) => finished(await supabase.from('plaetze').delete().eq('id', id))

export const lagerAnlegen = async (name: string) => {
  const { data: { user } } = await supabase.auth.getUser()
  pruefe(await supabase.from('lager').insert({ name, verantwortlich: user?.id }))
  await synchronisieren()
  const { data } = await supabase.from('lager').select('id').eq('name', name).single()
  pruefe(await supabase.from('orte').insert([{ lager_id: data?.id, name: 'Container', typ: 'lager' },
    { lager_id: data?.id, name: 'Kofferraum', typ: 'kofferraum' }]))
  // Wer ein Lager anlegt, wird automatisch Mitglied (falls noch keins hat)
  await supabase.from('profile').update({ lager_id: data?.id }).eq('id', user?.id ?? '').is('lager_id', null)
  await synchronisieren()
  return data?.id as number
}

export const lagerUmbenennen = async (id: number, name: string) => finished(await supabase.from('lager').update({ name }).eq('id', id))

export const lagerLoeschen = async (id: number) => finished(await supabase.from('lager').delete().eq('id', id))

export const profilLoeschen = async (id: string) => finished(await supabase.from('profile').delete().eq('id', id))

export const profilAendern = async (id: string, felder: { name?: string; freigegeben?: boolean; admin?: boolean; lagerId?: number | null }) => {
  const updates: Record<string, unknown> = {}
  if (felder.name !== undefined) updates.name = felder.name
  if (felder.freigegeben !== undefined) updates.freigegeben = felder.freigegeben
  if (felder.admin !== undefined) updates.admin = felder.admin
  if (felder.lagerId !== undefined) updates.lager_id = felder.lagerId
  return finished(await supabase.from('profile').update(updates).eq('id', id))
}

export const projektAnlegen = async (name: string) => finished(await supabase.from('projekte').insert({ name }))
export const projektUmbenennen = async (id: number, name: string) => finished(await supabase.from('projekte').update({ name }).eq('id', id))
export const projektArchivieren = async (id: number, archiviert: boolean) => finished(await supabase.from('projekte').update({ archiviert }).eq('id', id))
export const projektLoeschen = async (id: number) => finished(await supabase.from('projekte').delete().eq('id', id))
