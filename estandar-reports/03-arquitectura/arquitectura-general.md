# Arquitectura general

```mermaid
graph LR
    U[Usuario] --> C[Componente]
    C -->|GET + filtros, JWT| GW[Gateway /api/...]
    GW --> MS[Microservicio dueño<br/>TenantScope por mid/eid]
    MS -->|JSON| C
    C -->|filas DTO + filtros| DS[dominio-pdf / dominio-excel service]
    DS -->|ReporteTabla| AD[ReportPdfService / ReportExcelService]
    AD --> B[ReportBrandingService<br/>GET /api/municipalities/public/{mid}]
    AD -->|lazy import| M[jsPDF / exceljs]
    M --> DL[download-util → file-saver]
```

1. El componente ya tiene los datos de pantalla (del microservicio dueño, filtrados por tenant en el backend).
2. Los mapea a su DTO de reporte (`RecursoReporteFila`, …) con nombres ya resueltos y llama al servicio del dominio.
3. El servicio del dominio arma el `ReportTable` (columnas, título, nombre) y lo pasa al adaptador del formato.
4. El adaptador pide el membrete, carga el motor con import dinámico, dibuja y descarga. Nada viaja al servidor.

## Servicios por dominio (`src/app/core/reports/<dominio>/`)

| Dominio | Modelo (DTO + columnas) | PDF | Excel |
| --- | --- | --- | --- |
| Recurso | `recurso-report.ts` | `recurso-pdf.ts` | `recurso-excel.ts` |
| Incidente | `incidente-report.ts` | `incidente-pdf.ts` | `incidente-excel.ts` |
| Subasignación | `subasignacion-report.ts` | `subasignacion-pdf.ts` | `subasignacion-excel.ts` |
| Catálogo | `catalogo-report.ts` | `catalogo-pdf.ts` | `catalogo-excel.ts` |
| Penalties | `penalties-report.ts` | `penalties-pdf.ts` | `penalties-excel.ts` |
| Municipalities | `municipalities-report.ts` | `municipalities-pdf.ts` | `municipalities-excel.ts` |
| Users | `users-report.ts` | `users-pdf.ts` | `users-excel.ts` |

## Adaptadores comunes (`src/app/core/reports/template/`)

| Archivo | Rol |
| --- | --- |
| `report.ts` | `ReportTable`, `Letterhead`, `ReportFilter`, `ReportColumn` |
| `report-constants.ts` | `REPORT_CONSTANTS` (desde `REPORT_*`) y `PERMISSION_CONSTANTS` |
| `report-format.ts` | `reportFileName`, `todayIso`, `isoDateTime` |
| `download-util.ts` | `download(blob, nombre, mime)` |
| `report-branding.ts` | Membrete del tenant y `canExport()` |
| `report-pdf.ts` | Adaptador PDF (jsPDF + autotable) |
| `report-excel.ts` | Adaptador XLSX (exceljs) |

Cambiar de motor es cambiar un adaptador: los servicios de dominio solo producen `ReportTable`.
