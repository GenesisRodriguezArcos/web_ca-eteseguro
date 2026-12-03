// Evidencias antes/después del commit d9c7e5a con gateway simulado (intercepción de red).
// Uso: node evidencias.cjs <antes|despues> <puerto>
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const [, , version, port] = process.argv;
const OUT = `${__dirname}/evidencias/${version}${process.env.FORZAR_500 ? (process.env.TAG || '-error500') : ''}`;
fs.mkdirSync(OUT, { recursive: true });
const BASE = `http://localhost:${port}`;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64({ alg: 'HS256' })}.${b64({ uid: 'u-71000001', eid: 'ENT_1', roles: ['OPERADOR_ENTIDAD'], given_name: 'Rosa Elena', family_name: 'Vargas Quispe', exp: 4102444800 })}.firma`;
const session = { token, roles: ['OPERADOR_ENTIDAD'], loginKind: 'dni', profile: { firstName: 'Rosa Elena', lastName: 'Vargas Quispe' } };

const inc = (n, tipo, sev, estado) => ({
  id: `inc-${n}`, trackingCode: `INC-2026-00${n}`, emergencyType: tipo, severity: sev, currentStatus: estado,
  location: { lat: -13.08 - n / 1000, lng: -76.37 }, responsibleEntityIds: ['ENT_1'], alertIds: ['a1'],
  createdAt: new Date().toISOString(), consolidatedEvidence: [],
});
const lista = [inc(1, 'INCENDIO', 'ALTA', 'VERIFICACION_PENDIENTE'), inc(2, 'ROBO', 'MEDIA', 'VERIFICACION_PENDIENTE')];
const sse = { ...inc(9, 'ACCIDENTE_TRANSITO', 'ALTA', 'VERIFICACION_PENDIENTE'), trackingCode: 'INC-SSE-0009' };

const registro = { version, peticiones: [], consola: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    headless: true, defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1.5 },
  });
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && registro.consola.push(m.text().slice(0, 200)));
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const url = req.url();
    if (!url.startsWith('https://lab.vallegrande.edu.pe')) return req.continue();
    const path = new URL(url).pathname;
    const cors = { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
    const json = (body, status = 200) => req.respond({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (path.endsWith('/api/incidents/stream')) {
      await sleep(4000); // llega después de la carga inicial, como un evento real
      return req.respond({ status: 200, headers: { ...cors, 'Cache-Control': 'no-cache' }, contentType: 'text/event-stream',
        body: `retry: 600000\nevent: incident-event\ndata: ${JSON.stringify(sse)}\n\n` });
    }
    if (path.endsWith('/stream')) return req.respond({ status: 200, headers: cors, contentType: 'text/event-stream', body: 'retry: 600000\n\n' });
    if (req.method() !== 'GET') {
      registro.peticiones.push({ metodo: req.method(), ruta: path, cuerpo: req.postData() ? JSON.parse(req.postData()) : null });
      const cuerpo = req.postData() ? JSON.parse(req.postData()) : {};
      // Validación real del backend develop: CreateManualIncidentRequest.emergencyType es @NotNull.
      if (path.endsWith('/manual') && process.env.FORZAR_500)
        return json({ status: 500, message: 'Servicio de incidentes no disponible' }, 500);
      if (path.endsWith('/manual') && !cuerpo.emergencyType)
        return json({ status: 400, message: 'El tipo de emergencia es obligatorio' }, 400);
      return json({ ...lista[0], id: 'inc-nuevo' });
    }
    if (path.endsWith('/api/incidents/enriched') || path.endsWith('/api/incidents')) return json(lista);
    if (/\/api\/incidents\/(enriched\/)?inc-\d+$/.test(path)) return json(lista.find((i) => path.endsWith(i.id)) ?? lista[0]);
    return json([]);
  });

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate((s) => localStorage.setItem('cs.auth.session', JSON.stringify(s)), session);
  await page.goto(`${BASE}/emergencias`, { waitUntil: 'domcontentloaded' });
  await sleep(9000);
  const texto = await page.evaluate(() => document.body.innerText);
  registro.sseRecibido = texto.includes('INC-SSE-0009');
  await page.screenshot({ path: `${OUT}/01-lobby-tras-evento-sse.png` });

  const [btn] = await page.$$("xpath/.//button[contains(., 'Nueva incidencia')]");
  if (!btn) throw new Error('Botón "Nueva incidencia" no visible');
  await btn.click();
  await sleep(2500);
  const modal = await page.$('app-incident-create, app-emergencias-crear');
  await page.screenshot({ path: `${OUT}/02-modal-nueva-incidencia.png` });
  registro.modalTieneTipo = (await page.evaluate(() => document.body.innerText)).toLowerCase().includes('tipo de emergencia');

  const [incendio] = await page.$$("xpath/.//app-incident-create//button[contains(., 'Incendio')] | .//app-emergencias-crear//button[contains(., 'Incendio')]");
  if (incendio) await incendio.click();
  const area = await page.$('app-incident-create textarea, app-emergencias-crear textarea');
  if (area) await area.type('Humo denso en vivienda, reportado por patrullaje.');
  const mapa = await page.$('app-incident-create .leaflet-container, app-emergencias-crear .leaflet-container');
  if (mapa) {
    const bb = await mapa.boundingBox();
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  }
  await sleep(800);
  await page.screenshot({ path: `${OUT}/03-formulario-completo.png` });
  const botones = await page.$$("xpath/.//app-incident-create//button | .//app-emergencias-crear//button");
  for (const b of botones.reverse()) {
    const t = await b.evaluate((e) => e.innerText);
    if (/crear|registrar|confirmar|guardar/i.test(t)) { await b.click(); break; }
  }
  await sleep(2500);
  await page.screenshot({ path: `${OUT}/04-tras-envio.png` });
  await sleep(6000);
  registro.botonTras8s = await page.evaluate(() => [...document.querySelectorAll('app-incident-create button')].map((b) => b.innerText.trim()).filter((t) => /cre/i.test(t)));
  await page.screenshot({ path: `${OUT}/05-boton-8s-despues.png` });

  fs.writeFileSync(`${OUT}/registro.json`, JSON.stringify(registro, null, 2));
  console.log(JSON.stringify({ ...registro, modal: !!modal }, null, 1));
  await browser.close();
})().catch(async (e) => { console.error('FALLO', e.message); fs.writeFileSync(`${OUT}/registro.json`, JSON.stringify(registro, null, 2)); process.exit(1); });
