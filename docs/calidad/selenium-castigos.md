# Prueba funcional con Selenium: castigos

Desde la raíz del repositorio. El comando es igual en Windows, macOS y Linux:

```bash
npm run e2e:castigos
```

**Necesita** Node 22 o superior, Docker encendido y el repositorio `vg-ms-api-gateway` clonado en la misma carpeta que este. Si está en otro lugar, indíquelo en la variable `API_GATEWAY_DIR`. No necesita `npm install`, el `.env`, Atlas ni el stack normal. Los requisitos de la PC y las soluciones a problemas están en `docs/pruebas.md` de `vg-ms-api-gateway`.

## Qué hace el comando

1. Pide el DNI y la contraseña del SUPER_ADMIN de prueba. Con esos datos **crea ese usuario en el entorno temporal**. No los guarda, y la contraseña no aparece en pantalla.
2. La primera vez instala solo Selenium (25 MB, sin Angular) y descarga las imágenes. Si no hay Chrome, Selenium también lo descarga, y puede tardar varios minutos.
3. Levanta Mongo, Keycloak, auth, users, penalties, gateway y la web publicada, con datos ficticios. Usa puertos libres, así que no choca con el stack normal ni con un `ng serve`.
4. Ejecuta los 4 pasos en Chrome y borra todo el entorno, aunque un paso falle o se cancele con Ctrl+C. Si se cierra la ventana a la fuerza, lo borra la siguiente ejecución.

| Paso | Qué hace | Qué comprueba |
|---|---|---|
| 1 | Entra con credenciales incorrectas (DNI `00000000`) | Muestra el error, sigue en el login y la web usa el gateway de prueba |
| 2 | Entra con las credenciales correctas | Se abre el panel |
| 3 | Aplica un aviso (nivel 1, no bloquea) a un ciudadano sin castigo | Aparece el comprobante y la API devuelve nivel 1 |
| 4 | Retira ese castigo | La API devuelve nivel 0 |

- **Velocidad:** escribe tecla por tecla, marca en naranja cada elemento que usa y hace pausas de 1,8 s. Para cambiar la pausa, defina `E2E_PAUSE_MS` en milisegundos antes de ejecutar el comando. Por ejemplo: `set E2E_PAUSE_MS=3000` en CMD, `$env:E2E_PAUSE_MS=3000` en PowerShell o `export E2E_PAUSE_MS=3000` en macOS, Linux y Git Bash. Con `HEADLESS=1` no abre la ventana.
- **Elección del ciudadano:** la API busca una cuenta `ACTIVO`, sin entidad, sin castigo y cuyo único rol sea `CIUDADANO`. El buscador de la web no basta, porque también muestra al SUPER_ADMIN.
- **Seguridad:** la web publicada apunta al servidor real. El entorno cambia esa dirección en su copia, y la prueba comprueba en el navegador que se cambió: antes del login con las credenciales correctas y otra vez antes de aplicar el castigo. Si no, se detiene.
- **Evidencia:** capturas en `e2e/selenium/capturas/castigo-1.png` a `castigo-4.png`. Git las ignora.
- **Alcance:** prueba la web publicada (la versión está en `e2e/docker-compose.yml` de `vg-ms-api-gateway`), no los cambios locales sin publicar.

| Archivo | Para qué sirve |
|---|---|
| `e2e/selenium/run-penalty.mjs` | Prepara el entorno, ejecuta la prueba y lo borra |
| `e2e/selenium/penalty.e2e.mjs` | Los 4 pasos (`selenium-webdriver` y `node:test`) |
| `e2e/selenium/package.json` | La única dependencia: `selenium-webdriver` |
| `e2e/selenium/login.e2e.mjs` | Otra prueba: solo el login, con un gateway simulado (`npm run e2e:selenium`) |
