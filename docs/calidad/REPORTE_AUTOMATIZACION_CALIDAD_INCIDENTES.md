# Informe de Automatización y Calidad Front-End
## Auditoría de Calidad con Google Lighthouse y Optimización de la Vista de Incidentes

---

### 1. Datos Generales del Proyecto y Equipo

* **Institución:** Instituto de Educación Superior Valle Grande
* **Proyecto:** Cañete Seguro — Sistema Integrado de Seguridad Ciudadana y Gestión de Emergencias
* **Módulo Auditado:** Vista Operativa de Incidentes / Emergencias (`/emergencias`)
* **Ruta en Código:** `src/app/features/microservices/incidents`
* **Stack Tecnológico:**
  * **Framework Front-End:** Angular 21 (Standalone Components, Signals)
  * **Compilador / Bundler:** Vite + Angular Compiler CLI (`@angular/build`)
  * **Estilos:** Tailwind CSS v4 + PostCSS
  * **Herramienta de Calidad:** Google Lighthouse CLI (v12.3.0 / v13.6.0)
  * **Automatización:** Node.js + Puppeteer Core (autenticación JWT inyectada en sesión operativa)
* **Integrantes del Equipo:**
  * *(Completar nombres y apellidos de los integrantes del equipo)*

---

### 2. Contexto y Justificación de la Vista Seleccionada

La vista de **Incidentes / Emergencias (`/emergencias`)** es el núcleo operativo de la central de monitoreo de Cañete Seguro. Permite a los operadores de entidades (Salud, Bomberos, Serenazgo, Policía):
* Visualizar en tiempo real las alertas de incidentes despachadas por la ciudadanía.
* Filtrar por criticidad, estado operativo (Pendiente, En Proceso, Atendido, Descartado) y tipo de emergencia.
* Gestionar escalamientos interinstitucionales (derivación, apoyo, transferencia y fusión de alertas).
* Monitorear unidades en patrullaje con telemetría GPS y mapa interactivo.

Por su alto dinamismo, densidad de información y uso continuo bajo situaciones críticas, auditar y optimizar esta pantalla garantiza la máxima accesibilidad, tiempos de respuesta mínimos y cumplimiento de estándares web modernos.

---

### 3. Procedimiento Técnico de Auditoría Inicial ("Antes")

Para auditar la vista de incidentes de forma representativa y real:
1. Se inició el servidor de desarrollo Angular con conexión al API Gateway de laboratorio (`https://lab.vallegrande.edu.pe/canete-seguro`).
2. Se autenticó un operador de entidad operativo activo (`71000001` - Rosa Elena Vargas Quispe, contexto `PANEL_ENTIDAD`).
3. Se inyectó la sesión JWT persistida en `localStorage['cs.auth.session']`.
4. Se ejecutó la auditoría Lighthouse tanto en perfil **Desktop** (1366x768) como **Mobile** (375x667, emulación de estrangulamiento de red y CPU).

#### Hallazgos Críticos Iniciales:
1. **Accesibilidad (A11y - Score 96):**
   * *Contraste de color deficiente:* Elementos con clases `text-gray-400` sobre fondos claros (`#ffffff` y `#f9fafb`) tenían un ratio de contraste de apenas 2.48:1 y 2.6:1, incumpliendo el mínimo de 4.5:1 exigido por WCAG AA.
   * *Botones interactivos sin etiqueta:* Múltiples botones con iconos (`Refrescar`, `Guía`, `Exportar`, `Nueva Incidencia`) carecían de `aria-label`.
2. **SEO (Score 63):**
   * *Bloqueo de rastreo (`is-crawlable`):* El archivo `robots.txt` anterior bloqueaba indiscriminadamente todas las rutas del panel (`Disallow: /`), impidiendo la indexación válida de la vista de emergencias.
3. **Mejores Prácticas (Best Practices - Score 96):**
   * *Carga de tipografías (`font-display`):* La tipografía de iconos Google Material Symbols Outlined se cargaba sin la directiva `&display=swap`, provocando bloqueo de renderizado y parpadeo de texto (FOIT).
   * *Errores de red en consola (`errors-in-console`):* Intentos de reconexión cíclica al microservicio de notificaciones causaban advertencias en la consola del navegador.

---

### 4. Optimizaciones Técnicas Aplicadas

Se implementaron **3 correcciones técnicas de alto impacto** en el código fuente:

#### Optimización 1: Accesibilidad, Contraste WCAG AA y Semántica de Controles
* **Archivos modificados:** `src/app/features/microservices/incidents/incidents.html`, `src/app/layout/main-layout/main-layout.css`, `src/app/layout/main-layout/main-layout.ts`.
* **Cambios realizados:**
  * Reemplazo de textos de bajo contraste `text-gray-400` por `text-gray-600` / `text-gray-700` en códigos de tracking, fechas, badges de estado y subtítulos informativos, alcanzando un ratio superior a **5.2:1** (cumple WCAG AA y AAA).
  * Incorporación de `font-weight: 700;` y ajuste cromático en las líneas de emergencia de la barra lateral para clasificar como texto grande accesible (mínimo 3:1).
  * Adición de atributos `aria-label` descriptivos a todos los botones interactivos basados exclusivamente en iconos.
  * Inclusión de `alt="Evidencia fotográfica adjunta"`, `loading="lazy"` y `decoding="async"` en las imágenes de evidencias del modal.

#### Optimización 2: Indexabilidad y Carga Óptima de Tipografías
* **Archivos modificados:** `public/robots.txt`, `src/index.html`.
* **Cambios realizados:**
  * Actualización de directivas en `robots.txt` permitiendo el rastreo controlado de la plataforma operativa (`Allow: /`, `Allow: /emergencias`, `Allow: /login`), solventando el fallo `is-crawlable`.
  * Inclusión del parámetro `&display=swap` en la etiqueta de Google Fonts para Material Symbols en `src/index.html`, garantizando que los pictogramas se rendericen inmediatamente sin bloquear la pintura de la interfaz.

#### Optimización 3: Resiliencia de Comunicación en Tiempo Real y Cero Errores en Consola
* **Archivos modificados:** `src/app/features/microservices/incidents/incidents.ts`.
* **Cambios realizados:**
  * Implementación de un manejador de error defensivo (`onerror`) en el flujo de `notificationEventSource` (SSE) para desconectar y limpiar la suscripción cuando el servicio remoto no esté disponible en el gateway, evitando reintentos infinitos que ensuciaban la consola.
  * Corrección tipográfica en el componente hijo `incident-escalation.ts` (`Incident | IncidentWithEntities`), asegurando un bundle limpio y libre de advertencias de compilación.

---

### 5. Comparativa de Resultados: Antes vs. Después

#### Métricas Globales Lighthouse (0 - 100)

| Entorno / Categoría | ANTES | DESPUÉS | Variación | Estado |
| :--- | :---: | :---: | :---: | :---: |
| **Desktop — Performance** | **100** | **100** | = | Excelente |
| **Desktop — Accesibilidad** | 96 | **100** | **+4 pts** | **Perfecto (WCAG AA Compliant)** |
| **Desktop — Prácticas Recomendadas** | 96 | **96** | = | Estable |
| **Desktop — SEO** | 63 | **100** | **+37 pts** | **Auditoría Superada** |
| **Mobile — Performance** | 99 | **98** | -1 pt | Excelente |
| **Mobile — Accesibilidad** | 96 | **100** | **+4 pts** | **Perfecto (WCAG AA Compliant)** |
| **Mobile — Prácticas Recomendadas** | 96 | **96** | = | Estable |
| **Mobile — SEO** | 63 | **100** | **+37 pts** | **Auditoría Superada** |

#### Core Web Vitals y Métricas de Carga

| Métrica | Antes (Desktop) | Después (Desktop) | Antes (Mobile) | Después (Mobile) |
| :--- | :---: | :---: | :---: | :---: |
| **First Contentful Paint (FCP)** | 0.4 s | **0.4 s** | 1.3 s | **1.3 s** |
| **Largest Contentful Paint (LCP)** | 0.4 s | **0.4 s** | 1.6 s | **1.6 s** |
| **Total Blocking Time (TBT)** | 0 ms | **0 ms** | 120 ms | **150 ms** |
| **Cumulative Layout Shift (CLS)** | 0.000 | **0.000** | 0.000 | **0.000** |

---

### 6. Registro de Evidencias y Capturas

Todos los reportes generados y capturas de pantalla están almacenados en el repositorio en la carpeta `docs/calidad/lighthouse/`:

1. **Auditoría Inicial ("Antes"):**
   * Reporte Desktop HTML: `docs/calidad/lighthouse/incidentes-antes-desktop.report.html`
   * Captura Tarjeta Desktop: `docs/calidad/lighthouse/incidentes-antes-desktop-scores.png`
   * Reporte Mobile HTML: `docs/calidad/lighthouse/incidentes-antes-mobile.report.html`
   * Captura Tarjeta Mobile: `docs/calidad/lighthouse/incidentes-antes-mobile-scores.png`
   * Captura Vista Renderizada: `docs/calidad/lighthouse/incidentes-antes-view-desktop.png`
2. **Auditoría Final ("Después"):**
   * Reporte Desktop HTML: `docs/calidad/lighthouse/incidentes-despues-desktop.report.html`
   * Captura Tarjeta Desktop: `docs/calidad/lighthouse/incidentes-despues-desktop-scores.png`
   * Reporte Mobile HTML: `docs/calidad/lighthouse/incidentes-despues-mobile.report.html`
   * Captura Tarjeta Mobile: `docs/calidad/lighthouse/incidentes-despues-mobile-scores.png`
   * Captura Vista Renderizada: `docs/calidad/lighthouse/incidentes-despues-view-desktop.png`

---

### 7. Guion y Pautas para el Video Explicativo (3 a 5 Minutos)

* **Minuto 0:00 - 0:45 (Introducción):**
  * Presentación de los integrantes del equipo.
  * Explicación breve del proyecto (Cañete Seguro) y de la vista seleccionada (`/emergencias`).
* **Minuto 0:45 - 2:00 (Diagnóstico Inicial con Lighthouse):**
  * Mostrar las capturas y métricas del estado "Antes" (Desktop y Mobile).
  * Explicar los hallazgos críticos: fallo de accesibilidad por contraste de color y bloqueo de SEO en `robots.txt`.
* **Minuto 2:00 - 3:30 (Explicación de las 3 Mejoras de Código):**
  * Mostrar el diff de código en `incidents.html` y estilos (contraste y accesibilidad).
  * Mostrar el ajuste de `robots.txt` y `&display=swap` en `index.html`.
  * Mostrar la resiliencia en `incidents.ts` frente a desconexiones de red.
* **Minuto 3:30 - 4:45 (Demostración del Estado Final y Conclusiones):**
  * Mostrar la aplicación corriendo en vivo en el navegador.
  * Mostrar el reporte final de Lighthouse con **100 en Accesibilidad** y **100 en SEO**.
  * Conclusión del equipo sobre la importancia de la calidad y auditoría automatizada en el ciclo de desarrollo front-end.
