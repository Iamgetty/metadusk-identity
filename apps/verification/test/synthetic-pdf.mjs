/**
 * Deterministic PDF fixture builder. All fixtures are synthetic and contain no
 * personal data. Extra objects are explicit so tests can model active content,
 * forms and embedded files without checking in opaque binary samples.
 */
export function createSyntheticPdf({ catalogExtra = '', pageCount = 1, pageExtra = '', pageResources = '', contentStream = '', extraObjects = [] } = {}) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 30) {
    throw new RangeError('Synthetic PDF pageCount must be between 1 and 30.');
  }
  let source = '%PDF-1.4\n';
  const offsets = [0];
  const pageIds = Array.from({ length: pageCount }, (_, index) => 3 + index);
  const contentIds = Array.from({ length: pageCount }, (_, index) => 3 + pageCount + index);
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R${catalogExtra} >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`,
    ...pageIds.map((id, index) =>
      `${id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << ${pageResources} >> /Contents ${contentIds[index]} 0 R${pageExtra} >>\nendobj\n`),
    ...contentIds.map(id => `${id} 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'binary')} >>\nstream\n${contentStream}\nendstream\nendobj\n`),
    ...extraObjects,
  ];
  const objectNumbers = [];
  for (const object of objects) {
    const match = /^(\d+) 0 obj\n/.exec(object);
    if (!match) throw new Error('Synthetic PDF object must begin with an indirect object header.');
    objectNumbers.push(Number(match[1]));
    offsets.push(Buffer.byteLength(source, 'binary'));
    source += object;
  }
  const maxObject = Math.max(...objectNumbers);
  const xrefOffset = Buffer.byteLength(source, 'binary');
  source += `xref\n0 ${maxObject + 1}\n0000000000 65535 f \n`;
  const byNumber = new Map(objectNumbers.map((number, index) => [number, offsets[index + 1]]));
  for (let number = 1; number <= maxObject; number += 1) {
    const offset = byNumber.get(number);
    source += offset === undefined ? '0000000000 00000 f \n' : `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  source += `trailer\n<< /Size ${maxObject + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(source, 'binary');
}
