// Pruebas de UI con Selenium WebDriver sobre el login.
// Requiere el front levantado (`npm start`) en BASE_URL. El gateway se simula en :9000
// para que las pruebas dependan solo del frontend.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Builder, By, until } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4200';
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 9000);
const SCREENSHOTS_DIR = new URL('./capturas/', import.meta.url);
const WAIT_MS = 10_000;

let driver;
let gateway;
let step = 0;

/** Gateway falso: cualquier login responde 401, como lo haría el backend real. */
function startMockGateway() {
  gateway = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (req.url?.startsWith('/api/auth/login')) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'Credenciales incorrectas. Revisa tus datos.' }));
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) => gateway.listen(MOCK_PORT, resolve));
}

async function saveScreenshot(name) {
  step += 1;
  const SCREENSHOT_PNG = await driver.takeScreenshot();
  writeFileSync(
    new URL(`${String(step).padStart(2, '0')}-${name}.png`, SCREENSHOTS_DIR),
    SCREENSHOT_PNG,
    'base64'
  );
}

/** Resalta un elemento para que se note en la captura. */
async function highlight(el) {
  await driver.executeScript(
    "arguments[0].style.outline='3px solid #e11d48'; arguments[0].style.outlineOffset='3px';",
    el
  );
}

async function openCleanLogin() {
  await driver.get(`${BASE_URL}/login`);
  await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
  await driver.get(`${BASE_URL}/login`);
  await driver.wait(until.elementLocated(By.id('login-documento')), WAIT_MS);
  await driver.sleep(800); // deja terminar la animación de entrada
}

async function getVisibleText(selector) {
  const el = await driver.wait(until.elementLocated(selector), WAIT_MS);
  await driver.wait(until.elementIsVisible(el), WAIT_MS);
  return (await el.getText()).trim();
}

before(async () => {
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  await startMockGateway();
  const options = new chrome.Options().addArguments('--window-size=1440,900', '--lang=es-PE');
  if (process.env.HEADLESS !== '0') options.addArguments('--headless=new');
  driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
});

after(async () => {
  await driver?.quit();
  gateway?.close();
});

describe('Escenario 1: login inválido', () => {
  test('credenciales incorrectas muestran el error y no abren sesión', async () => {
    await openCleanLogin();
    await saveScreenshot('login-inicial');

    await driver.findElement(By.id('login-documento')).sendKeys('12345678');
    await driver.findElement(By.id('login-password')).sendKeys('claveIncorrecta');
    await saveScreenshot('login-credenciales-falsas');

    await driver.findElement(By.css('button[type="submit"]')).click();
    const banner = await driver.wait(
      until.elementLocated(By.css('.banner[role="alert"]')),
      WAIT_MS
    );
    await driver.wait(until.elementIsVisible(banner), WAIT_MS);
    await highlight(banner);
    await saveScreenshot('login-error-credenciales');

    assert.match(await banner.getText(), /Credenciales incorrectas/);
    assert.match(await driver.getCurrentUrl(), /\/login/);
    const session = await driver.executeScript('return Object.keys(localStorage).length');
    assert.equal(session, 0, 'no debe guardarse ninguna sesión');
  });
});

describe('Escenario 2: rutas protegidas', () => {
  for (const route of ['/dashboard', '/emergencias', '/usuarios']) {
    test(`sin sesión, ${route} redirige al login con returnUrl`, async () => {
      await openCleanLogin();
      await driver.get(`${BASE_URL}${route}`);
      await driver.wait(until.urlContains('/login'), WAIT_MS);
      await driver.wait(until.elementLocated(By.id('login-documento')), WAIT_MS);
      await driver.sleep(600);

      // Muestra la URL resultante dentro de la captura.
      await driver.executeScript(
        `const d = document.createElement('div');
         d.textContent = 'URL: ' + location.pathname + decodeURIComponent(location.search);
         d.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9999;background:#111;color:#fff;font:600 14px monospace;padding:8px 14px;border-radius:8px';
         document.body.appendChild(d);`
      );
      await saveScreenshot(`ruta-protegida${route.replace('/', '-')}`);

      const url = new URL(await driver.getCurrentUrl());
      assert.equal(url.pathname, '/login');
      assert.equal(url.searchParams.get('returnUrl'), route);
    });
  }
});

describe('Escenario 3: validación del formulario', () => {
  test('enviar vacío marca DNI y contraseña como obligatorios', async () => {
    await openCleanLogin();
    await driver.findElement(By.css('button[type="submit"]')).click();

    assert.equal(await getVisibleText(By.id('login-documento-error')), 'Ingresa tu DNI.');
    assert.equal(await getVisibleText(By.id('login-password-error')), 'Ingresa tu contraseña.');
    await saveScreenshot('formulario-vacio');
  });

  test('el DNI descarta letras y exige 8 dígitos', async () => {
    await openCleanLogin();
    const dni = await driver.findElement(By.id('login-documento'));
    await dni.sendKeys('12ab34');
    assert.equal(await dni.getAttribute('value'), '1234', 'solo deben quedar dígitos');

    await driver.findElement(By.id('login-password')).click(); // blur del DNI
    assert.equal(
      await getVisibleText(By.id('login-documento-error')),
      'El DNI debe tener exactamente 8 dígitos.'
    );
    await saveScreenshot('formulario-dni-corto');
  });

  test('la contraseña exige mínimo 4 caracteres', async () => {
    await openCleanLogin();
    await driver.findElement(By.id('login-documento')).sendKeys('12345678');
    await driver.findElement(By.id('login-password')).sendKeys('abc');
    assert.equal(
      await getVisibleText(By.id('login-password-error')),
      'La contraseña debe tener al menos 4 caracteres.'
    );
    await saveScreenshot('formulario-password-corta');
  });

  test('modo Entidad pide RUC de 11 dígitos que empiece con 1 o 2', async () => {
    await openCleanLogin();
    await driver.findElement(By.xpath("//label[.//input[@value='entidad']]")).click();
    const label = await driver.findElement(By.css('label[for="login-documento"]'));
    // Espera al re-render de Angular; si el texto nunca cambia, wait lanza y la prueba falla.
    await driver.wait(until.elementTextIs(label, 'RUC de la entidad'), WAIT_MS);

    await driver.findElement(By.id('login-documento')).sendKeys('30123456789');
    await driver.findElement(By.id('login-password')).click();
    assert.equal(
      await getVisibleText(By.id('login-documento-error')),
      'El RUC peruano debe iniciar con 1 o 2.'
    );
    await saveScreenshot('formulario-ruc-invalido');
  });

  test('con datos válidos los errores desaparecen', async () => {
    await openCleanLogin();
    await driver.findElement(By.id('login-documento')).sendKeys('12345678');
    await driver.findElement(By.id('login-password')).sendKeys('clave1234');
    await driver
      .findElement(By.css('h1, h2'))
      .click()
      .catch(() => {});
    assert.equal((await driver.findElements(By.css('.field__message'))).length, 0);
    await saveScreenshot('formulario-valido');
  });
});

describe('Escenario 4: zoom al 200 %', () => {
  test('el login se reacomoda sin scroll horizontal ni controles ocultos', async () => {
    // Una ventana de 1280 px al 200 % equivale a 640 px CSS con densidad 2 (WCAG 1.4.10).
    await driver.sendDevToolsCommand('Emulation.setDeviceMetricsOverride', {
      width: 640,
      height: 450,
      deviceScaleFactor: 2,
      mobile: false
    });
    try {
      await openCleanLogin();
      const overflow = await driver.executeScript(
        'return document.documentElement.scrollWidth - document.documentElement.clientWidth;'
      );
      assert.ok(overflow <= 0, `scroll horizontal de ${overflow}px`);
      for (const selector of [
        By.id('login-documento'),
        By.id('login-password'),
        By.css('button[type="submit"]')
      ]) {
        const el = await driver.findElement(selector);
        await driver.executeScript('arguments[0].scrollIntoView({ block: "center" });', el);
        assert.ok(await el.isDisplayed());
      }
      await saveScreenshot('zoom-200');
    } finally {
      await driver.sendDevToolsCommand('Emulation.clearDeviceMetricsOverride', {});
    }
  });
});
