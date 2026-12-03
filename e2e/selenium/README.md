# Pruebas Selenium E2E

Pruebas de UI automatizadas con Selenium WebDriver para validar el login y navegación básica.

## Requisitos

- Chrome/Chromium instalado
- Front levantado en `http://localhost:4200` (por defecto)
- Node.js

## Archivos

- **login.e2e.mjs**: Pruebas completas del login (credenciales, validación, rutas protegidas, zoom)
- **basic.e2e.mjs**: Pruebas básicas y simples (carga de página, navegación, validación básica)
- **penalty.e2e.mjs**: Pruebas específicas del módulo de castigos

## Ejecutar las pruebas

### Desde la raíz del proyecto

```bash
# Pruebas de login (completas)
npm run e2e:selenium

# Pruebas básicas (nuevas)
npm run e2e:basic

# Pruebas de castigos
npm run e2e:castigos
```

### Con variables de entorno

```bash
# En otra URL
BASE_URL=http://mi-servidor:8080 npm run e2e:basic

# En modo no headless (ver el navegador)
HEADLESS=0 npm run e2e:basic
```

## Qué se prueba

### Pruebas de login (login.e2e.mjs)
- ✅ Credenciales incorrectas muestran error
- ✅ Rutas protegidas redirigen a login
- ✅ Validación del formulario (DNI, contraseña)
- ✅ Modo Entidad con RUC
- ✅ Zoom al 200% (accesibilidad)

### Pruebas básicas (basic.e2e.mjs)
- ✅ Página de login carga correctamente
- ✅ Sin sesión, redirige a login
- ✅ Campos de documento y contraseña visibles
- ✅ Se puede escribir en los campos
- ✅ Enviar vacío muestra error
- ✅ DNI solo acepta números
- ✅ Layout responsive en móvil

## Screenshots

Las capturas de pantalla se guardan en:
- `capturas/` - para pruebas de login
- `capturas-basic/` - para pruebas básicas

## Agregar más pruebas

Para agregar una prueba nueva:

```javascript
test('descripción clara de lo que pruebas', async () => {
  // Arrange: prepara el estado
  await driver.get(`${BASE_URL}/login`);
  
  // Act: ejecuta la acción
  const elemento = await driver.findElement(By.id('mi-elemento'));
  await elemento.click();
  
  // Assert: valida el resultado
  assert.ok(await elemento.isDisplayed(), 'debe estar visible');
  
  // Screenshot: captura para evidencia
  await saveScreenshot('mi-prueba');
});
```

## Tips

- Usa `HEADLESS=0` para ver qué hace el navegador
- Las pruebas esperan IDs específicos (`login-documento`, `login-password`)
- Aumenta `WAIT_MS` si tus pruebas son lentas
- Usa `driver.sleep()` solo para esperar animaciones, no para tiempos

## Troubleshooting

**"Element not found"**: El elemento tarda en cargar → aumenta `WAIT_MS`

**"Chrome not found"**: Instala Chrome o define el path de Chromium

**"Connection refused"**: El front no está corriendo → `npm start` en otra terminal
