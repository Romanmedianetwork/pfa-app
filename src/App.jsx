import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import logo from './logo.png'

const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)
const PFA = { nume: 'Denumire PFA', cui: 'CUI', regcom: 'Nr. Registrul Comerțului', adresa: 'Adresă', iban: 'IBAN', banca: 'Banca', serie: 'Serie facturi', mentiune: 'Mențiune pe factură' }
const CLIENT = { nume: 'Nume client', cui: 'CUI (firme)', adresa: 'Adresă', email: 'Email' }
const today = () => new Date().toLocaleDateString('sv-SE')
const ziua = d => d.split('-').reverse().join('.')
const money = (n, m) => new Intl.NumberFormat('ro-RO', { style: 'currency', currency: m }).format(n)
const total = items => items.reduce((s, i) => s + Math.round(i.cant * i.pret * 100), 0) / 100

function Fields({ labels, value, onChange }) {
  return Object.entries(labels).map(([k, label]) => (
    <label key={k}>{label}<input value={value[k] || ''} required={k === 'nume' || k === 'serie'}
      onChange={e => onChange({ ...value, [k]: e.target.value })} /></label>
  ))
}

export default function App() {
  const [session, setSession] = useState(undefined)
  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = db.auth.onAuthStateChange((_, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return null
  return session ? <Main key={session.user.id} /> : <Login />
}

function Login() {
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    const f = new FormData(e.target)
    const { error } = await db.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') })
    if (error) setError('Nu am putut intra: ' + error.message)
  }
  return <form className="login" onSubmit={submit}>
    <img className="logo" src={logo} alt="Roman Media Network" />
    <h1>PFA-ul meu</h1>
    <label>Email<input name="email" type="email" required /></label>
    <label>Parolă<input name="password" type="password" required /></label>
    <button>Intră în cont</button>
    <p className="error">{error}</p>
  </form>
}

function Main() {
  const [tab, setTab] = useState('Panou')
  const [profile, setProfile] = useState({ serie: 'PFA', mentiune: 'Neplătitor de TVA' })
  const [clients, setClients] = useState([])
  const [invoices, setInvoices] = useState([])
  const [msg, setMsg] = useState('')
  const [ready, setReady] = useState(false)

  async function load() {
    const [p, c, i] = await Promise.all([
      db.from('profiles').select().maybeSingle(),
      db.from('clients').select(),
      db.from('invoices').select().order('number', { ascending: false }),
    ])
    const error = p.error || c.error || i.error
    if (error) return setMsg('Nu am putut încărca datele: ' + error.message)
    if (p.data) setProfile(p.data.data)
    setClients(c.data); setInvoices(i.data); setReady(true)
  }
  useEffect(() => { load() }, [])

  async function save(query, ok) {
    const { error } = await query
    setMsg(error ? 'Nu s-a salvat: ' + error.message : ok)
    if (!error) await load()
    return !error
  }
  const shared = { profile, setProfile, clients, invoices, save }

  return <>
    <nav>
      <img className="logo" src={logo} alt="Roman Media Network" />
      {['Panou', 'Facturi', 'Cheltuieli', 'Documente', 'Clienți', 'Datele PFA'].map(t =>
        <button key={t} className={t === tab ? 'on' : ''} onClick={() => { setTab(t); setMsg('') }}>{t}</button>)}
      <button onClick={() => db.auth.signOut()}>Ieși</button>
    </nav>
    <main>
      <p className="msg" role="status">{msg}</p>
      {tab === 'Cheltuieli' ? <Expenses /> : tab === 'Documente' ? <Documents /> : !ready ? <p>Se încarcă…</p> : tab === 'Panou' ? <Dashboard invoices={invoices} /> : tab === 'Facturi' ? <Invoices {...shared} /> : tab === 'Clienți' ? <Clients {...shared} /> :
        <>
          <form onSubmit={e => { e.preventDefault(); save(db.from('profiles').upsert({ data: profile }), 'Date salvate.') }}>
            <h1>Datele PFA</h1><Fields labels={PFA} value={profile} onChange={setProfile} /><button>Salvează</button>
          </form>
          <Export invoices={invoices} clients={clients} />
        </>}
    </main>
  </>
}

function Clients({ clients, save }) {
  const [c, setC] = useState({})
  async function submit(e) {
    e.preventDefault()
    const row = c.id ? { id: c.id, data: c.data } : { data: c.data }
    if (await save(db.from('clients').upsert(row), 'Client salvat.')) setC({})
  }
  return <>
    <form onSubmit={submit}>
      <h1>{c.id ? 'Modifică clientul' : 'Client nou'}</h1>
      <Fields labels={CLIENT} value={c.data || {}} onChange={data => setC({ ...c, data })} />
      <button>Salvează clientul</button>
    </form>
    <ul>{clients.map(x => <li key={x.id}><span>{x.data.nume}</span><button onClick={() => setC(x)}>Modifică</button></li>)}</ul>
  </>
}

function Invoices({ profile, clients, invoices, save }) {
  const empty = { clientId: '', data: today(), scadenta: today(), moneda: 'RON', items: [{ desc: '', cant: 1, pret: 0 }] }
  const [f, setF] = useState(null)
  const [view, setView] = useState(null)
  if (view) return <Print inv={view} back={() => setView(null)} />
  if (!profile.nume) return <p>Completează întâi fila „Datele PFA”.</p>
  const set = (k, v) => setF({ ...f, [k]: v })
  const item = (n, k, v) => set('items', f.items.map((x, i) => i === n ? { ...x, [k]: v } : x))

  async function submit(e) {
    e.preventDefault()
    const series = profile.serie
    const number = Math.max(0, ...invoices.filter(i => i.series === series).map(i => i.number)) + 1
    const data = { ...f, pfa: profile, client: clients.find(c => c.id === f.clientId).data }
    if (await save(db.from('invoices').insert({ series, number, data }), 'Factură salvată.')) setF(null)
  }

  function incasare(i) {
    const data = { ...i.data }
    if (data.incasata) {
      if (!window.confirm('Anulezi încasarea acestei facturi?')) return
      delete data.incasata; delete data.incasatRON
    } else {
      const zi = window.prompt('Data încasării (AAAA-LL-ZZ)', today())
      if (zi === null) return
      if (!/^\d{4}-\d{2}-\d{2}$/.test(zi) || isNaN(Date.parse(zi))) return window.alert('Scrie data ca AAAA-LL-ZZ, de exemplu 2026-12-29.')
      let ron = total(data.items)
      if (data.moneda !== 'RON') {
        const r = window.prompt(`Cât înseamnă în RON cei ${money(ron, data.moneda)}?`)
        if (r === null) return
        ron = Number(r.replace(',', '.'))
        if (!(ron > 0)) return window.alert('Scrie o sumă în RON, fără separator de mii.')
      }
      data.incasata = zi; data.incasatRON = ron
    }
    save(db.from('invoices').update({ data }).eq('id', i.id), data.incasata ? 'Factură marcată ca încasată.' : 'Încasare anulată.')
  }

  if (!f) return <>
    <h1>Facturi</h1>
    {clients.length ? <button onClick={() => setF(empty)}>Factură nouă</button> : <p>Adaugă întâi un client în fila „Clienți”.</p>}
    <ul>{invoices.map(i => <li key={i.id}>
      <span>{i.series} {i.number}, {i.data.client.nume}<br /><small>{ziua(i.data.data)}{i.data.incasata && `, încasată ${ziua(i.data.incasata)}`}</small></span>
      <b>{money(total(i.data.items), i.data.moneda)}</b>
      <button onClick={() => incasare(i)}>{i.data.incasata ? 'Anulează încasarea' : 'Marchează încasată'}</button>
      <button onClick={() => setView(i)}>Deschide</button></li>)}</ul>
  </>

  return <form onSubmit={submit}>
    <h1>Factură nouă</h1>
    <label>Client<select required value={f.clientId} onChange={e => set('clientId', e.target.value)}>
      <option value="">Alege clientul</option>{clients.map(c => <option key={c.id} value={c.id}>{c.data.nume}</option>)}</select></label>
    <label>Data<input type="date" required value={f.data} onChange={e => set('data', e.target.value)} /></label>
    <label>Scadență<input type="date" required min={f.data} value={f.scadenta} onChange={e => set('scadenta', e.target.value)} /></label>
    <label>Moneda<select value={f.moneda} onChange={e => set('moneda', e.target.value)}>
      {['RON', 'EUR', 'USD', 'GBP'].map(m => <option key={m}>{m}</option>)}</select></label>
    {f.items.map((x, n) => <fieldset key={n}>
      <label>Serviciu<input required value={x.desc} onChange={e => item(n, 'desc', e.target.value)} /></label>
      <label>Cantitate<input type="number" min="0.01" step="0.01" required value={x.cant} onChange={e => item(n, 'cant', e.target.value)} /></label>
      <label>Preț<input type="number" min="0" step="0.01" required value={x.pret} onChange={e => item(n, 'pret', e.target.value)} /></label>
      {f.items.length > 1 && <button type="button" onClick={() => set('items', f.items.filter((_, i) => i !== n))}>Șterge rândul</button>}
    </fieldset>)}
    <button type="button" onClick={() => set('items', [...f.items, { desc: '', cant: 1, pret: 0 }])}>Adaugă rând</button>
    <p><b>Total: {money(total(f.items), f.moneda)}</b></p>
    <button>Salvează factura</button> <button type="button" onClick={() => setF(null)}>Renunță</button>
  </form>
}

function Print({ inv, back }) {
  const d = inv.data, p = d.pfa, c = d.client
  return <article>
    <div className="no-print"><button onClick={back}>Înapoi</button> <button onClick={() => window.print()}>Salvează PDF</button></div>
    <img className="logo" src={logo} alt="Roman Media Network" />
    <h1>Factura {inv.series} {inv.number}</h1>
    <p>Data: {ziua(d.data)}<br />Scadență: {ziua(d.scadenta)}</p>
    <div className="parties">
      <p><b>Furnizor</b><br />{p.nume}<br />{p.cui && <>CUI: {p.cui}<br /></>}{p.regcom && <>Nr. Reg. Com.: {p.regcom}<br /></>}{p.adresa && <>{p.adresa}<br /></>}{p.iban && <>IBAN: {p.iban}<br /></>}{p.banca}</p>
      <p><b>Client</b><br />{c.nume}<br />{c.cui && <>CUI: {c.cui}<br /></>}{c.adresa}<br />{c.email}</p>
    </div>
    <table><thead><tr><th>Serviciu</th><th>Cant.</th><th>Preț</th><th>Valoare</th></tr></thead>
      <tbody>{d.items.map((x, n) => <tr key={n}><td>{x.desc}</td><td>{x.cant}</td><td>{money(x.pret, d.moneda)}</td><td>{money(total([x]), d.moneda)}</td></tr>)}</tbody></table>
    <h2>Total de plată: {money(total(d.items), d.moneda)}</h2>
    <p>{p.mentiune}</p>
  </article>
}

const CATEGORII = ['Echipamente', 'Software și abonamente', 'Transport', 'Telefon și internet', 'Consumabile', 'Altele']

function Expenses() {
  const empty = () => ({ data: today(), furnizor: '', suma: '', categorie: CATEGORII[0], deductibil: true })
  const [f, setF] = useState(empty)
  const [file, setFile] = useState(null)
  const [list, setList] = useState([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState({})
  const set = (k, v) => setF({ ...f, [k]: v })

  async function load() {
    const { data, error } = await db.from('expenses').select()
    if (error) return setMsg('Nu am putut încărca cheltuielile: ' + error.message)
    setList(data.sort((a, b) => b.data.data.localeCompare(a.data.data)))
  }
  useEffect(() => { load() }, [])

  async function submit(e) {
    e.preventDefault()
    const form = e.target
    setBusy(true); setMsg('')
    let photo = null
    if (file) {
      const { data } = await db.auth.getUser()
      photo = `${data.user.id}/${crypto.randomUUID()}.${file.name.split('.').pop().toLowerCase()}`
      const { error } = await db.storage.from('bonuri').upload(photo, file)
      if (error) { setBusy(false); return setMsg('Poza nu s-a încărcat: ' + error.message) }
    }
    const { error } = await db.from('expenses').insert({ data: { ...f, suma: Number(f.suma) }, photo })
    setBusy(false)
    if (error) return setMsg('Nu s-a salvat: ' + error.message)
    form.reset(); setF(empty()); setFile(null); setMsg('Cheltuială salvată.'); load()
  }

  async function show(x) {
    const { data, error } = await db.storage.from('bonuri').createSignedUrl(x.photo, 300)
    if (error) return setMsg('Nu am putut deschide bonul: ' + error.message)
    setLink({ [x.id]: data.signedUrl })
  }

  async function remove(x) {
    if (!window.confirm(`Ștergi cheltuiala de la ${x.data.furnizor}?`)) return
    const { error } = await db.from('expenses').delete().eq('id', x.id)
    if (error) return setMsg('Nu s-a șters: ' + error.message)
    if (x.photo) await db.storage.from('bonuri').remove([x.photo])
    setMsg('Cheltuială ștearsă.'); load()
  }

  const deductibil = list.filter(x => x.data.deductibil).reduce((s, x) => s + Math.round(x.data.suma * 100), 0) / 100

  return <>
    <h1>Cheltuieli</h1>
    <p role="status">{msg}</p>
    <form onSubmit={submit}>
      <label>Bon sau factură (poză ori PDF)<input type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files[0] || null)} /></label>
      <label>Data<input type="date" required value={f.data} onChange={e => set('data', e.target.value)} /></label>
      <label>Furnizor<input required value={f.furnizor} onChange={e => set('furnizor', e.target.value)} /></label>
      <label>Suma (RON)<input type="number" min="0.01" step="0.01" required value={f.suma} onChange={e => set('suma', e.target.value)} /></label>
      <label>Categorie<select value={f.categorie} onChange={e => set('categorie', e.target.value)}>
        {CATEGORII.map(c => <option key={c}>{c}</option>)}</select></label>
      <p><button type="button" className={f.deductibil ? 'on' : ''} aria-pressed={f.deductibil}
        onClick={() => set('deductibil', !f.deductibil)}>{f.deductibil ? 'Deductibilă' : 'Nedeductibilă'}</button></p>
      <button disabled={busy}>{busy ? 'Se salvează…' : 'Salvează cheltuiala'}</button>
    </form>
    <p><b>Total marcat deductibil: {money(deductibil, 'RON')}</b></p>
    <ul>{list.map(x => <li key={x.id}>
      <span>{x.data.furnizor}<br /><small>{ziua(x.data.data)}, {x.data.categorie}</small></span>
      <b>{money(x.data.suma, 'RON')}</b>
      {x.photo && (link[x.id] ? <a href={link[x.id]} target="_blank" rel="noreferrer">Deschide</a> : <button onClick={() => show(x)}>Bon</button>)}
      <button onClick={() => remove(x)}>Șterge</button></li>)}</ul>
  </>
}

// CSV pentru Excel în română: separator „;”, virgulă zecimală, BOM pentru diacritice
function celula(v) {
  let t = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '')
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = "'" + t
  return `"${t.replace(/"/g, '""')}"`
}

function descarca(nume, randuri) {
  const text = '\ufeff' + randuri.map(r => r.map(celula).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = `${nume}-${today()}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Export({ invoices, clients }) {
  const [msg, setMsg] = useState('')

  function facturi() {
    descarca('facturi', [['Serie', 'Număr', 'Data', 'Scadență', 'Client', 'CUI client', 'Servicii', 'Total', 'Moneda', 'Data încasării', 'Încasat RON'],
      ...invoices.map(i => [i.series, i.number, i.data.data, i.data.scadenta, i.data.client.nume, i.data.client.cui,
        i.data.items.map(x => `${x.desc} (${x.cant} x ${x.pret})`).join(', '), total(i.data.items), i.data.moneda, i.data.incasata, i.data.incasatRON])])
  }

  async function cheltuieli() {
    setMsg('')
    const { data, error } = await db.from('expenses').select()
    if (error) return setMsg('Nu am putut exporta: ' + error.message)
    descarca('cheltuieli', [['Data', 'Furnizor', 'Suma RON', 'Categorie', 'Deductibilă', 'Are bon atașat'],
      ...data.sort((a, b) => a.data.data.localeCompare(b.data.data)).map(x =>
        [x.data.data, x.data.furnizor, x.data.suma, x.data.categorie, x.data.deductibil ? 'da' : 'nu', x.photo ? 'da' : 'nu'])])
  }

  const clienti = () => descarca('clienti', [Object.values(CLIENT), ...clients.map(c => Object.keys(CLIENT).map(k => c.data[k]))])

  return <form onSubmit={e => e.preventDefault()}>
    <h1>Export date</h1>
    <p><small>Fișiere care se deschid în Excel sau Numbers. Nu includ pozele bonurilor și documentele.</small></p>
    <p className="actiuni">
      <button type="button" onClick={facturi}>Facturi</button>
      <button type="button" onClick={cheltuieli}>Cheltuieli</button>
      <button type="button" onClick={clienti}>Clienți</button>
    </p>
    <p role="status">{msg}</p>
  </form>
}

const TIPURI = ['Acte PFA', 'Contracte', 'Declarații', 'Altele']
// Stocarea acceptă doar nume simple: fără diacritice și caractere speciale
const curat = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_')

function Documents() {
  const [tip, setTip] = useState(TIPURI[0])
  const [file, setFile] = useState(null)
  const [list, setList] = useState(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState({})
  const bucket = db.storage.from('bonuri')
  const folder = async () => `${(await db.auth.getUser()).data.user.id}/documente`

  async function load() {
    const { data, error } = await bucket.list(await folder(), { limit: 1000, sortBy: { column: 'name', order: 'desc' } })
    if (error) return setMsg('Nu am putut încărca documentele: ' + error.message)
    setList(data.filter(x => x.id))
  }
  useEffect(() => { load() }, [])

  async function submit(e) {
    e.preventDefault()
    const form = e.target
    if (file.size > 10485760) return setMsg('Fișierul depășește 10 MB.')
    setBusy(true); setMsg('')
    const { error } = await bucket.upload(`${await folder()}/${Date.now()}__${curat(tip)}__${curat(file.name)}`, file)
    setBusy(false)
    if (error) return setMsg('Documentul nu s-a încărcat: ' + error.message)
    form.reset(); setFile(null); setMsg('Document salvat.'); load()
  }

  async function show(x) {
    const { data, error } = await bucket.createSignedUrl(`${await folder()}/${x.name}`, 300)
    if (error) return setMsg('Nu am putut deschide documentul: ' + error.message)
    setLink({ [x.name]: data.signedUrl })
  }

  async function remove(x, nume) {
    if (!window.confirm(`Ștergi documentul ${nume}?`)) return
    const { error } = await bucket.remove([`${await folder()}/${x.name}`])
    if (error) return setMsg('Nu s-a șters: ' + error.message)
    setMsg('Document șters.'); load()
  }

  return <>
    <h1>Documente</h1>
    <p role="status">{msg}</p>
    <form onSubmit={submit}>
      <label>Tip<select value={tip} onChange={e => setTip(e.target.value)}>{TIPURI.map(t => <option key={t}>{t}</option>)}</select></label>
      <label>Fișier (PDF sau poză, maximum 10 MB)<input type="file" required accept="image/*,application/pdf,.doc,.docx" onChange={e => setFile(e.target.files[0] || null)} /></label>
      <button disabled={busy}>{busy ? 'Se încarcă…' : 'Salvează documentul'}</button>
    </form>
    {!list ? <p>Se încarcă…</p> : !list.length ? <p>Nu ai încă documente.</p> : <ul>{list.map(x => {
      const [timp, categorie, ...rest] = x.name.split('__')
      const nume = rest.join('__') || x.name
      return <li key={x.name}>
        <span>{nume}<br /><small>{categorie?.replace(/_/g, ' ').replace('Declaratii', 'Declarații')}, {new Date(Number(timp)).toLocaleDateString('ro-RO')}</small></span>
        {link[x.name] ? <a href={link[x.name]} target="_blank" rel="noreferrer">Deschide</a> : <button onClick={() => show(x)}>Arată</button>}
        <button onClick={() => remove(x, nume)}>Șterge</button></li>
    })}</ul>}
  </>
}

const suma = list => list.reduce((t, n) => t + Math.round(n * 100), 0) / 100

// Salariul minim de la 1 ianuarie al anului în care se realizează venitul
const SALARIU_MINIM = { 2026: 4050, 2027: 4325 }

function taxe(venit, sm, salariat) {
  const net = Math.max(0, venit)
  const cas = net >= 24 * sm ? 0.25 * 24 * sm : net >= 12 * sm ? 0.25 * 12 * sm : 0
  const baza = Math.min(net, 72 * sm)
  const cass = 0.1 * (salariat ? baza : Math.max(baza, 6 * sm))
  const impozit = 0.1 * Math.max(0, net - cas - cass)
  return { cas, cass, impozit, total: cas + cass + impozit }
}

function Taxe({ an, venit }) {
  const [salariat, setSalariat] = useState(() => {
    try { return localStorage.getItem('salariat') === 'da' } catch { return false }
  })
  const sm = SALARIU_MINIM[an]
  if (!sm) return <p><small>Nu am regulile de taxe pentru anul {an}.</small></p>
  const t = taxe(venit, sm, salariat)
  const set = v => {
    setSalariat(v)
    try { localStorage.setItem('salariat', v ? 'da' : 'nu') } catch {}
  }
  return <>
    <h3>Taxe estimate pe {an}</h3>
    <label>Ai și salariu, de cel puțin 6 salarii minime pe an?
      <select value={salariat ? 'da' : 'nu'} onChange={e => set(e.target.value === 'da')}>
        <option value="nu">Nu</option><option value="da">Da</option>
      </select></label>
    <ul>
      {[['CAS (pensie)', t.cas], ['CASS (sănătate)', t.cass], ['Impozit pe venit', t.impozit], ['Total estimat', t.total]]
        .map(([nume, v]) => <li key={nume}><span>{nume}</span><b>{money(v, 'RON')}</b></li>)}
    </ul>
    <p><small>Estimare orientativă pentru PFA în sistem real, pe venitul net încasat până acum. Nu acoperă norma de venit,
      pensionarii sau alte excepții. În primul an ori fără încasări, întreabă un contabil dacă datorezi CASS minim.
      {an === '2027' && ' Regulile pentru 2027 se pot schimba.'}</small></p>
  </>
}

function Dashboard({ invoices }) {
  const [an, setAn] = useState(today().slice(0, 4))
  const [expenses, setExpenses] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    db.from('expenses').select().then(({ data, error }) => error ? setError(error.message) : setExpenses(data))
  }, [])
  if (error) return <p className="error">Nu am putut încărca cheltuielile: {error}</p>
  if (!expenses) return <p>Se încarcă…</p>

  const ani = [...new Set([today().slice(0, 4), ...expenses.map(x => x.data.data.slice(0, 4)),
    ...invoices.flatMap(i => [i.data.data, i.data.incasata].filter(Boolean).map(d => d.slice(0, 4)))])].sort().reverse()
  const emise = invoices.filter(i => i.data.data.startsWith(an))
  const incasat = suma(invoices.filter(i => i.data.incasata?.startsWith(an)).map(i => i.data.incasatRON))
  const chelt = expenses.filter(x => x.data.data.startsWith(an))
  const deductibile = suma(chelt.filter(x => x.data.deductibil).map(x => x.data.suma))
  const rows = [
    ['Facturat în RON', suma(emise.filter(i => i.data.moneda === 'RON').map(i => total(i.data.items)))],
    ['Încasat', incasat],
    ['Cheltuieli totale', suma(chelt.map(x => x.data.suma))],
    ['Cheltuieli deductibile', deductibile],
  ]
  const valuta = emise.filter(i => i.data.moneda !== 'RON').length

  return <>
    <h1>Panou</h1>
    <label>Anul<select value={an} onChange={e => setAn(e.target.value)}>{ani.map(a => <option key={a}>{a}</option>)}</select></label>
    <ul>{rows.map(([nume, v]) => <li key={nume}><span>{nume}</span><b>{money(v, 'RON')}</b></li>)}</ul>
    <h2>Venit net: {money(suma([incasat, -deductibile]), 'RON')}</h2>
    <p><small>Încasat minus cheltuieli deductibile, înainte de taxe.</small></p>
    <Taxe an={an} venit={suma([incasat, -deductibile])} />
    {valuta > 0 && <p><small>Facturi în valută, neincluse în „Facturat în RON”: {valuta}.</small></p>}
  </>
}
