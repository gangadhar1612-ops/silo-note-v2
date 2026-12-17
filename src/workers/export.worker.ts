import type { JSONContent } from '@tiptap/core';
import pdfMake from 'pdfmake/build/pdfmake';
import vfs from 'pdfmake/build/vfs_fonts';
import type { DocumentPageSetup } from '../storage/db';
import {
  buildPdfMakeDefinition,
  serializeToDocxBuffer,
  serializeToHtml,
  serializeToMarkdown,
  serializeToPlainText,
  serializeToRtf,
} from '../storage/documentFormats';

let vfsReady = false;
function ensurePdfMakeVfs() {
  if (vfsReady) return;
  try {
    const pm = pdfMake as unknown as {
      addVirtualFileSystem?: (fsMap: Record<string, unknown>) => void;
    };
    if (typeof pm.addVirtualFileSystem === 'function') {
      pm.addVirtualFileSystem(vfs as Record<string, unknown>);
    }
  } finally {
    vfsReady = true;
  }
}

interface ExportRequest {
  type:
    | 'EXPORT_DOCX'
    | 'EXPORT_PDF'
    | 'EXPORT_MD'
    | 'EXPORT_TXT'
    | 'EXPORT_RTF'
    | 'EXPORT_HTML';
  requestId: string;
  title: string;
  doc: JSONContent;
  pageSetup?: DocumentPageSetup;
}

function encodeUtf8Buffer(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
}

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    switch (msg.type) {
      case 'EXPORT_TXT': {
        const buffer = encodeUtf8Buffer(serializeToPlainText(msg.title, msg.doc));
        self.postMessage(
          { type: 'EXPORT_READY', requestId: msg.requestId, mime: 'text/plain;charset=utf-8', buffer },
          { transfer: [buffer] },
        );
        break;
      }
      case 'EXPORT_MD': {
        const buffer = encodeUtf8Buffer(serializeToMarkdown(msg.title, msg.doc));
        self.postMessage(
          { type: 'EXPORT_READY', requestId: msg.requestId, mime: 'text/markdown;charset=utf-8', buffer },
          { transfer: [buffer] },
        );
        break;
      }
      case 'EXPORT_HTML': {
        const buffer = encodeUtf8Buffer(serializeToHtml(msg.title, msg.doc));
        self.postMessage(
          { type: 'EXPORT_READY', requestId: msg.requestId, mime: 'text/html;charset=utf-8', buffer },
          { transfer: [buffer] },
        );
        break;
      }
      case 'EXPORT_RTF': {
        const buffer = encodeUtf8Buffer(serializeToRtf(msg.title, msg.doc));
        self.postMessage(
          { type: 'EXPORT_READY', requestId: msg.requestId, mime: 'application/rtf', buffer },
          { transfer: [buffer] },
        );
        break;
      }
      case 'EXPORT_DOCX': {
        const buffer = await serializeToDocxBuffer(msg.title, msg.doc, msg.pageSetup);
        self.postMessage(
          {
            type: 'EXPORT_READY',
            requestId: msg.requestId,
            mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            buffer,
          },
          { transfer: [buffer] },
        );
        break;
      }
      case 'EXPORT_PDF': {
        ensurePdfMakeVfs();
        const def = buildPdfMakeDefinition(msg.title, msg.doc, msg.pageSetup);
        const created = pdfMake.createPdf(def);
        const uint8 = (await created.getBuffer()) as Uint8Array;
        const buffer = uint8.buffer.slice(uint8.byteOffset, uint8.byteOffset + uint8.byteLength);
        self.postMessage(
          { type: 'EXPORT_READY', requestId: msg.requestId, mime: 'application/pdf', buffer },
          { transfer: [buffer] },
        );
        break;
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'EXPORT_ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Download failed',
    });
  }
};
