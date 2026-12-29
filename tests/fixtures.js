import JSZip from 'jszip';
export async function makeEpub({duplicateQuote=false}={}){
  const zip=new JSZip();
  zip.file('mimetype','application/epub+zip');
  zip.file('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('book.opf','<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test-id</dc:identifier><dc:title>Garden of Notes</dc:title><dc:creator>Test Writer</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="first" href="first.xhtml" media-type="application/xhtml+xml"/><item id="second" href="second.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="first"/><itemref idref="second"/></spine></package>');
  zip.file('nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="first.xhtml">First chapter</a></li><li><a href="second.xhtml">Second chapter</a></li></ol></nav></body></html>');
  zip.file('first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>First</title></head><body><h1>First chapter</h1><p id="quote">A small garden grows in the margins of a page.</p>'+(duplicateQuote?'<p>Later, the writer repeated:</p><p id="repeated">A small garden grows in the margins of a page.</p>':'')+'</body></html>');
  zip.file('second.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Second</title></head><body><h1>Second chapter</h1><p>Another quiet morning.</p></body></html>');
  return zip.generateAsync({type:'uint8array'});
}
export function makePdf({rotation=0,blankSecond=false,multiline=false}={}){
  const stream=multiline?'BT /F1 18 Tf 40 700 Td (Alpha beta gamma delta) Tj 0 -26 Td (Second line has several words) Tj 0 -26 Td (Third line remains untouched) Tj ET':'BT /F1 24 Tf 40 700 Td (A test page) Tj ET';
  const rotate=' /Rotate '+rotation;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]'+rotate+' /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]'+rotate+' /Resources << /Font << /F1 5 0 R >> >> '+(blankSecond?'':'/Contents 6 0 R')+' >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let pdf='%PDF-1.4\n';const offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
  const xref=pdf.length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return new TextEncoder().encode(pdf);
}
