/** Descarga compartida (§6.1): el binario nace y muere en el navegador, nunca viaja al servidor. */
export async function download(
  content: Blob | ArrayBuffer,
  fileName: string,
  type: string
): Promise<void> {
  // file-saver is CommonJS: the production bundle only exposes it as `default`, so `{ saveAs }` came back undefined.
  const mod = await import('file-saver');
  const saveAs = mod.saveAs ?? (mod as unknown as { default: typeof mod.saveAs }).default;
  saveAs(content instanceof Blob ? content : new Blob([content], { type: type }), fileName);
}

export const MIME = {
  PDF: 'application/pdf',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
} as const;
