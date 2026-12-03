// Flujo funcional con Selenium en un entorno aislado: login incorrecto, login correcto, aplicar un castigo y retirarlo.
// Se ejecuta con `npm run e2e:castigos` (run-penalty.mjs), que levanta el entorno y pide las credenciales.
import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Builder, By, Key, until } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';

// Direcciones que usa la página. El navegador de la prueba las abre en los puertos del entorno aislado.
const BASE_URL = 'http://localhost:4200/web-seguro-app';
const GATEWAY = 'http://localhost:9000';
const { E2E_DNI: DNI, E2E_PASSWORD: PASSWORD, WEB_ADDRESS, GATEWAY_ADDRESS } = process.env;
const PAUSE_MS = Number(process.env.E2E_PAUSE_MS ?? 1800);
const KEY_MS = PAUSE_MS / 15;
const WAIT_MS = 90_000; // Para PCs lentas.
const SCREENSHOTS = new URL('./capturas/', import.meta.url);
const USERS = '/api/auth/admin/users';
// Otro DNI: los intentos fallidos podrían bloquear la cuenta del administrador.
const UNKNOWN_DNI = '00000000';
const REASON = 'Prueba funcional con Selenium: castigo temporal de ejemplo';

let driver;
let token;
let citizen;
let usesLocalGateway = false;
let loggedIn = false;
let applied = false;

async function api(method, path, body) {
  const response = await fetch(`http://${GATEWAY_ADDRESS}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60_000)
  });
  assert.ok(response.ok, `La API respondió ${response.status} a ${method}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const rows = async (path) => {
  const body = await api('GET', path);
  return Array.isArray(body) ? body : body.data;
};
const penaltyPath = (id) => `${USERS}/${id}/penalty`;

async function penaltyLevel() {
  const { penaltyLevel: level } = await api('GET', penaltyPath(citizen.id));
  assert.equal(typeof level, 'number', 'La API no devolvió el nivel del castigo');
  return level;
}

/**
 * Cuenta ACTIVO, sin castigo y cuyo único rol es CIUDADANO. El buscador de la web no basta: también muestra cuentas
 * sin entidad, como la del SUPER_ADMIN. Debe estar ACTIVO porque retirar un castigo siempre deja la cuenta así.
 */
async function chooseCitizen() {
  const role = (await rows('/api/auth/admin/roles')).find((r) => r.roleName === 'CIUDADANO');
  assert.ok(role, 'No existe el rol CIUDADANO');
  for (const user of await rows(USERS)) {
    const onlyCitizen = user.roleIds?.length === 1 && user.roleIds[0] === role.id;
    if (user.status !== 'ACTIVO' || user.entityId || !onlyCitizen) continue;
    citizen = { id: user.id, dni: user.dni };
    if ((await penaltyLevel()) === 0) return;
  }
  citizen = undefined;
  assert.fail('No hay un ciudadano activo y sin castigo');
}

/** La web publicada llama al servidor real si no se cambia su dirección: ningún login ni castigo debe llegar allí. */
async function assertLocalGateway() {
  const calls = await driver.executeScript(
    "return performance.getEntriesByType('resource').map(r => r.name).filter(url => url.includes('/api/'));"
  );
  usesLocalGateway = calls.length > 0 && calls.every((url) => url.startsWith(`${GATEWAY}/`));
  assert.ok(usesLocalGateway, `La web no usa solo el gateway local: ${calls.map((c) => new URL(c).origin)}`);
}

const pause = () => driver.sleep(PAUSE_MS);

async function step(text) {
  console.log(`  > ${text}`);
  await pause();
}

const highlight = (element) =>
  driver.executeScript(
    "arguments[0].scrollIntoView({block:'center'}); arguments[0].style.outline='3px solid #f97316';",
    element
  );

async function visible(locator) {
  const element = await driver.wait(until.elementLocated(locator), WAIT_MS);
  return driver.wait(until.elementIsVisible(element), WAIT_MS);
}

async function click(locator) {
  const element = await visible(locator);
  await highlight(element);
  await pause();
  await driver.wait(until.elementIsEnabled(element), WAIT_MS);
  await element.click();
  await pause();
}

/** Tecla por tecla, para que se pueda leer. */
async function type(locator, text) {
  const input = await visible(locator);
  await highlight(input);
  await input.click();
  const { length } = await input.getProperty('value');
  await input.sendKeys(Key.END, ...Array(length).fill(Key.BACK_SPACE));
  for (const key of text) {
    await input.sendKeys(key);
    await driver.sleep(KEY_MS);
  }
  await pause();
}

async function submitLogin(dni, password) {
  await step('Escribir el DNI y la contraseña');
  await type(By.id('login-documento'), dni);
  await type(By.id('login-password'), password);
  await click(By.css('button[type="submit"]'));
}

before(async () => {
  assert.ok(DNI && PASSWORD && WEB_ADDRESS && GATEWAY_ADDRESS, 'Use npm run e2e:castigos');
  ({ token } = await api('POST', '/api/auth/login', { dni: DNI, password: PASSWORD, context: 'APP' }));
  await chooseCitizen();

  mkdirSync(SCREENSHOTS, { recursive: true });
  const options = new chrome.Options().addArguments('--window-size=1440,1000', '--lang=es-PE');
  if (process.env.HEADLESS === '1') options.addArguments('--headless=new');
  // Solo este navegador: las dos direcciones van al entorno aislado, aunque otro stack use esos puertos.
  options.addArguments(
    `--host-resolver-rules=MAP localhost:4200 ${WEB_ADDRESS}, MAP localhost:9000 ${GATEWAY_ADDRESS}`
  );
  // Los avisos de contraseñas de Chrome taparían la página.
  options.setUserPreferences({
    credentials_enable_service: false,
    'profile.password_manager_enabled': false,
    'profile.password_manager_leak_detection': false
  });
  // Selenium descarga Chrome y su driver si no están instalados.
  driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
});

after(async () => {
  await driver?.quit();
});

describe('Iniciar sesión, aplicar un castigo y retirarlo', () => {
  let number = 0;

  afterEach(async () => {
    number += 1;
    const png = await driver.takeScreenshot();
    writeFileSync(new URL(`castigo-${number}.png`, SCREENSHOTS), png, 'base64');
  });

  test('1. Con credenciales incorrectas muestra un error y no inicia sesión', async () => {
    await step('Abrir la pantalla de inicio de sesión');
    await driver.get(`${BASE_URL}/login`);
    // El límite normal (250) podría ocultar las llamadas a la API si la página carga muchos archivos.
    await driver.executeScript('performance.setResourceTimingBufferSize(10000);');
    await submitLogin(UNKNOWN_DNI, 'clave-incorrecta');

    const error = await visible(By.css('.banner[role="alert"]'));
    await highlight(error);
    await step(`Mensaje mostrado: ${(await error.getText()).split('\n').at(-1)}`);
    assert.match(await driver.getCurrentUrl(), /\/login/);
    await assertLocalGateway();
  });

  test('2. Con credenciales correctas entra al panel', async (t) => {
    if (!usesLocalGateway) return t.skip('La web debe usar el gateway local');
    await step('Iniciar sesión con las credenciales correctas');
    await submitLogin(DNI, PASSWORD);

    await driver.wait(async () => !(await driver.getCurrentUrl()).includes('/login'), WAIT_MS);
    await visible(By.css('a[href$="/castigos"]'));
    loggedIn = true;
    await pause();
  });

  test('3. Aplica un aviso a un ciudadano que no tenía castigo', async (t) => {
    if (!loggedIn) return t.skip('Sin sesión no se aplica ningún castigo');
    await step('Abrir la sección Castigos');
    await click(By.css('a[href$="/castigos"]'));
    await step('Registrar un castigo nuevo');
    await click(By.css('.cas-board .cas-btn--primary'));

    await step('Buscar al ciudadano sin castigo por su DNI');
    await type(By.css('input[aria-label="Buscar ciudadano"]'), citizen.dni);
    const match = By.xpath(
      `//button[contains(@class,'cas-picker__item')][.//span[contains(@class,'cas-num') and normalize-space()='${citizen.dni}']]`
    );
    await visible(match);
    assert.equal((await driver.findElements(match)).length, 1, 'Debe coincidir un solo ciudadano');
    await click(match);

    await step('Escribir el motivo');
    await type(By.id('castigo-motivo'), REASON);
    await step('Confirmar el aviso (nivel 1, no bloquea al ciudadano)');
    // data-next="1" es el aviso: con otro nivel no encuentra el botón y no aplica nada.
    const confirm = await visible(By.css('.cas-modal__footer .cas-btn--escalar[data-next="1"]'));
    await driver.wait(until.elementIsEnabled(confirm), WAIT_MS);
    await highlight(confirm);
    await pause();
    await assertLocalGateway();
    assert.equal(await penaltyLevel(), 0, 'El ciudadano ya tiene un castigo: no se aplica otro');
    applied = true;
    await confirm.click();

    await highlight(await visible(By.css('.cas-receipt')));
    assert.equal(await penaltyLevel(), 1);
    await pause();
  });

  test('4. Retira el castigo y el ciudadano vuelve a quedar sin sanción', async (t) => {
    if (!applied) return t.skip('No hay ningún castigo de prueba que retirar');
    await step('Cerrar el comprobante');
    await click(By.xpath("//footer[contains(@class,'cas-modal__footer')]//button[normalize-space()='Listo']"));

    await step('Buscar el castigo recién aplicado');
    await type(By.id('cas-buscar-vigentes'), citizen.dni);
    await step('Quitar la sanción');
    await click(
      By.xpath(
        `//p[contains(@class,'cas-folder__dni')]/span[normalize-space()='${citizen.dni}']/ancestor::li[1]//button[starts-with(@aria-label,'Quitar sanción de')]`
      )
    );
    await click(By.css('[role="alertdialog"] .cas-btn--ok'));

    await driver.wait(async () => (await penaltyLevel()) === 0, WAIT_MS);
    await step('El ciudadano quedó otra vez sin castigo');
  });
});
