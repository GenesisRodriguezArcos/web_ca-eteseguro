// Pruebas Selenium básicas y fáciles
// Requiere el front levantado (`npm start`) en BASE_URL
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Builder, By, until } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4200';
const WAIT_MS = 10_000;
const SCREENSHOTS_DIR = new URL('./capturas-basic/', import.meta.url);

let driver;

async function saveScreenshot(name) {
  const screenshot = await driver.takeScreenshot();
  writeFileSync(
    new URL(`${name}.png`, SCREENSHOTS_DIR),
    screenshot,
    'base64'
  );
}

before(async () => {
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const options = new chrome.Options().addArguments('--window-size=1440,900', '--lang=es-PE');
  if (process.env.HEADLESS !== '0') options.addArguments('--headless=new');
  driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
});

after(async () => {
  await driver?.quit();
});

describe('Pruebas básicas de navegación', () => {
  test('la página de login carga correctamente', async () => {
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia el storage DESPUÉS de navegar a una URL válida
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    // Espera a que el input esté visible (Angular tarda en renderizar)
    const loginForm = await driver.wait(
      until.elementLocated(By.id('login-documento')),
      WAIT_MS
    );
    
    // Espera a que esté realmente visible en el DOM
    await driver.wait(until.elementIsVisible(loginForm), WAIT_MS);
    
    assert.ok(await loginForm.isDisplayed(), 'El formulario debe estar visible');
    await saveScreenshot('01-login-carga');
  });

  test('sin sesión, acceder a /dashboard redirige a login', async () => {
    await driver.get(`${BASE_URL}/dashboard`);
    
    // Limpia el storage DESPUÉS de navegar
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    
    // Espera a que redirija al login
    await driver.wait(until.urlContains('/login'), WAIT_MS);
    
    const url = await driver.getCurrentUrl();
    assert.ok(url.includes('/login'), 'Debe redirigir al login');
    await saveScreenshot('02-redirige-login');
  });
});

describe('Pruebas de elementos visibles', () => {
  test('el login tiene campos de documento y contraseña', async () => {
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia DESPUÉS de navegar a URL válida
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    // Espera a que Angular renderice el formulario
    const documento = await driver.wait(
      until.elementLocated(By.id('login-documento')),
      WAIT_MS
    );
    
    // Asegúrate que esté visible
    await driver.wait(until.elementIsVisible(documento), WAIT_MS);
    await driver.sleep(300); // pequeña pausa para animaciones
    
    const password = await driver.findElement(By.id('login-password'));
    const boton = await driver.findElement(By.css('button[type="submit"]'));
    
    assert.ok(await documento.isDisplayed(), 'Campo documento debe estar visible');
    assert.ok(await password.isDisplayed(), 'Campo contraseña debe estar visible');
    assert.ok(await boton.isDisplayed(), 'Botón submit debe estar visible');
    await saveScreenshot('03-formulario-completo');
  });

  test('se puede escribir en los campos del login', async () => {
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia DESPUÉS de navegar
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    const documento = await driver.wait(
      until.elementLocated(By.id('login-documento')),
      WAIT_MS
    );
    await driver.wait(until.elementIsVisible(documento), WAIT_MS);
    
    const password = await driver.findElement(By.id('login-password'));
    
    await documento.sendKeys('12345678');
    await password.sendKeys('password123');
    
    assert.equal(await documento.getAttribute('value'), '12345678');
    assert.equal(await password.getAttribute('value'), 'password123');
    await saveScreenshot('04-campos-completos');
  });
});

describe('Pruebas de validación simple', () => {
  test('enviar login vacío muestra error', async () => {
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia DESPUÉS de navegar
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    const boton = await driver.wait(
      until.elementLocated(By.css('button[type="submit"]')),
      WAIT_MS
    );
    
    await boton.click();
    
    // Espera a que aparezca algún mensaje de error
    await driver.wait(
      until.elementLocated(By.css('[role="alert"]')),
      WAIT_MS
    );
    
    await saveScreenshot('05-error-vacio');
  });

  test('el DNI solo acepta números', async () => {
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia DESPUÉS de navegar
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    const documento = await driver.wait(
      until.elementLocated(By.id('login-documento')),
      WAIT_MS
    );
    await driver.wait(until.elementIsVisible(documento), WAIT_MS);
    
    await documento.sendKeys('abc123xyz');
    const valor = await documento.getAttribute('value');
    
    // Solo deben quedar números
    assert.ok(/^\d*$/.test(valor), 'Solo debe contener dígitos');
    await saveScreenshot('06-dni-solo-numeros');
  });
});

describe('Pruebas de responsive', () => {
  test('el layout se adapta a pantalla móvil', async () => {
    // Cambia el tamaño de ventana primero
    await driver.manage().window().setRect({ width: 375, height: 812 });
    
    await driver.get(`${BASE_URL}/login`);
    
    // Limpia DESPUÉS de navegar
    await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
    await driver.sleep(300);
    
    const documento = await driver.wait(
      until.elementLocated(By.id('login-documento')),
      WAIT_MS
    );
    
    await driver.wait(until.elementIsVisible(documento), WAIT_MS);
    
    assert.ok(await documento.isDisplayed(), 'Debe ser visible en móvil');
    await saveScreenshot('07-mobile-login');
  });
});
