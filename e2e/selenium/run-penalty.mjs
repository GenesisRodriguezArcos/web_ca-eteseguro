// npm run e2e:castigos: levanta un entorno de prueba aislado, ejecuta penalty.e2e.mjs y lo borra todo.
// Necesita Node 22+, Docker encendido y el clon de vg-ms-api-gateway (en la misma carpeta que este repositorio, o API_GATEWAY_DIR).
// No usa .env, Atlas ni el stack normal: los datos son ficticios y el usuario de prueba se crea con lo que se escriba aquí.
// Opcionales: E2E_DNI y E2E_PASSWORD (no pregunta), E2E_PAUSE_MS (pausa entre acciones, 1800) y HEADLESS=1 (sin ventana).
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const ROOT = resolve(HERE, '../..');
const COMPOSE = join('e2e', 'docker-compose.yml');
const SLOW_PC_SECONDS = 900;
const CITIZENS = ['70000001', '70000002', '70000003'];
const { E2E_DNI, E2E_PASSWORD, API_GATEWAY_DIR, ...cleanEnv } = process.env;
const SECRET = randomBytes(24).toString('hex');

function stop(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

if (Number(process.versions.node.split('.')[0]) < 22) stop(`Selenium necesita Node 22 o superior (esta PC tiene ${process.version}).`);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** `hidden`: no muestra lo que se escribe. */
async function ask(question, hidden = false) {
  process.stdout.write(question);
  const output = hidden ? new Writable({ write: (chunk, encoding, done) => done() }) : process.stdout;
  const reader = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  reader.on('SIGINT', () => process.exit(130));
  const answer = await reader.question('');
  reader.close();
  if (hidden) process.stdout.write('\n');
  return answer.trim();
}

const gateway = (
  API_GATEWAY_DIR
    ? [API_GATEWAY_DIR]
    : ['../vg-ms-api-gateway', '../api-gateway', '../backend/vg-ms-api-gateway', '../../backend/vg-ms-api-gateway']
)
  .map((dir) => resolve(ROOT, dir))
  .find((dir) => existsSync(join(dir, COMPOSE)));
if (!gateway) {
  stop(
    'No se encontró vg-ms-api-gateway (con su carpeta e2e). Clónelo en la misma carpeta que este repositorio,\n' +
      'o indique dónde está con la variable API_GATEWAY_DIR.'
  );
}
if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  stop('Docker no responde. Abra Docker Desktop, espere a que termine de iniciar y vuelva a ejecutar el comando.');
}

const dni = E2E_DNI || (await ask('DNI del SUPER_ADMIN de prueba (8 dígitos): '));
const password = E2E_PASSWORD || (await ask('Contraseña: ', true));
if (!/^\d{8}$/.test(dni) || dni === '00000000' || CITIZENS.includes(dni)) stop('Ese DNI no sirve: use 8 dígitos, por ejemplo 12345678.');
if (!password) stop('Falta la contraseña.');

if (![HERE, ROOT].some((dir) => existsSync(join(dir, 'node_modules', 'selenium-webdriver')))) {
  console.log('Instalando Selenium (solo la primera vez)...');
  // Con shell: en Windows, npm es un archivo .cmd.
  const install = spawnSync('npm ci --no-audit --no-fund', { cwd: HERE, stdio: 'inherit', shell: true, env: cleanEnv });
  if (install.status !== 0) stop('No se pudo instalar Selenium: revise la conexión a Internet.');
}

const composeEnv = { ...cleanEnv, E2E_SECRET: SECRET };
const compose = (args, options = {}) =>
  spawnSync('docker', ['compose', '-f', COMPOSE, ...args], {
    cwd: gateway,
    env: composeEnv,
    encoding: 'utf8',
    ...options
  });
const removeAll = () => compose(['down', '-v', '--remove-orphans'], { stdio: 'ignore' });

removeAll(); // Lo que quedara de una ejecución cerrada a la fuerza.
process.on('exit', () => {
  console.log('Borrando el entorno de prueba...');
  removeAll();
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));

console.log('Levantando el entorno de prueba (la primera vez descarga las imágenes)...');
// La descarga va aparte: no cuenta en el tiempo límite del arranque.
if (compose(['pull', '--policy', 'missing'], { stdio: 'inherit' }).status !== 0) {
  stop('No se pudieron descargar las imágenes: revise la conexión a Internet y el espacio de Docker.');
}
const up = compose(['up', '-d', '--wait', '--wait-timeout', String(SLOW_PC_SECONDS)], { stdio: 'inherit' });
if (up.status !== 0) {
  compose(['logs', '--tail', '15'], { stdio: 'inherit' });
  stop('El entorno de prueba no arrancó. Cierre otros programas (necesita unos 2 GB de memoria libre en Docker).');
}

const address = (service, port) => compose(['port', service, String(port)]).stdout.trim();
const keycloakUrl = `http://${address('keycloak', 8090)}`;
const gatewayAddress = address('gateway', 9100);
const webAddress = address('web', 8080);

/** Repite hasta que responda bien: en una PC lenta, los servicios tardan en contestar por primera vez. */
async function until(url, options = {}) {
  const limit = Date.now() + SLOW_PC_SECONDS * 1000;
  let last = '';
  while (Date.now() < limit) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60_000) });
      if (response.ok) return response;
      last = `respondió ${response.status}`;
      if (response.status === 401) break;
    } catch (error) {
      last = error.message;
    }
    await sleep(2000);
  }
  return stop(`${new URL(url).pathname}: ${last}`);
}

const post = (body, token) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  body: JSON.stringify(body)
});

// 1. Datos ficticios de vg-ms-users.
const id = (n) => `65a1b2c3d4e5f6a7b8c9d0${String(n).padStart(2, '0')}`;
const ADMIN_ID = id(10);
const user = (userId, userDni, firstName, roleId) => `{
  _id: ObjectId('${userId}'), dni: '${userDni}', first_name: '${firstName}', last_name: 'De Prueba', status: 'ACTIVO',
  alert_app_access: true, role_ids: [ObjectId('${roleId}')], created_at: new Date(), updated_at: new Date() }`;
const role = (roleId, name) =>
  `{ _id: ObjectId('${roleId}'), role_name: '${name}', status: 'ACTIVO', created_at: new Date(), updated_at: new Date() }`;
const seed = compose(['exec', '-T', 'mongo', 'mongo', '--quiet', 'db_users'], {
  input: `
    var roles = db.roles.insertMany([${role(id(1), 'SUPER_ADMIN')}, ${role(id(2), 'CIUDADANO')}]);
    var users = db.users.insertMany([${[
      user(ADMIN_ID, dni, 'Administrador', id(1)),
      ...CITIZENS.map((citizen, i) => user(id(20 + i), citizen, `Ciudadano ${i + 1}`, id(2)))
    ].join()}]);
    print('SEEDED ' + roles.insertedIds.length + ' ' + users.insertedIds.length);
  `
});
if (!seed.stdout?.includes('SEEDED 2 4')) stop(`No se pudieron crear los datos de prueba:\n${seed.stdout}${seed.stderr}`);

// 2. El usuario de prueba en Keycloak, con los mismos datos que guarda vg-ms-users.
await until(`${keycloakUrl}/realms/PRS`);
const login = await until(`${keycloakUrl}/realms/master/protocol/openid-connect/token`, {
  method: 'POST',
  body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'e2e', password: SECRET })
});
const { access_token: adminToken } = await login.json();
const realm = `${keycloakUrl}/admin/realms/PRS`;
const created = await until(
  `${realm}/users`,
  post(
    {
      username: dni,
      email: 'admin@example.com',
      firstName: 'Administrador',
      lastName: 'De Prueba',
      enabled: true,
      emailVerified: true,
      attributes: { uid: [ADMIN_ID], dni: [dni], loginTipo: ['PERSONAL'], appRoles: ['SUPER_ADMIN'] },
      credentials: [{ type: 'password', value: password, temporary: false }]
    },
    adminToken
  )
);
const roleResponse = await until(`${realm}/roles/SUPER_ADMIN`, { headers: { Authorization: `Bearer ${adminToken}` } });
const userId = created.headers.get('location').split('/').at(-1);
await until(`${realm}/users/${userId}/role-mappings/realm`, post([await roleResponse.json()], adminToken));

// 3. Un primer login por la API: confirma que todo está conectado antes de abrir el navegador.
await until(`http://${gatewayAddress}/api/auth/login`, post({ dni, password, context: 'APP' }));
console.log('Entorno listo. Se abrirá Chrome (si no está instalado, Selenium lo descarga la primera vez)...');

const test = spawn(process.execPath, ['--test', '--test-reporter=spec', 'penalty.e2e.mjs'], {
  cwd: HERE,
  env: {
    ...cleanEnv,
    E2E_DNI: dni,
    E2E_PASSWORD: password,
    GATEWAY_ADDRESS: gatewayAddress,
    WEB_ADDRESS: webAddress
  },
  stdio: 'inherit'
});
test.on('exit', (code) => {
  console.log(code === 0 ? 'Selenium: todo pasó. Capturas en e2e/selenium/capturas/' : 'Selenium: falló, revise los mensajes.');
  process.exit(code ?? 1);
});
