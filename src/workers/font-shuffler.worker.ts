import { shuffleFontCmap } from './font-shuffler';

interface ShuffleRequest {
  type: 'SHUFFLE_FONTS';
  requestId: string;
  regularBuffer: ArrayBuffer;
  boldBuffer: ArrayBuffer;
  slots?: number;
}

self.onmessage = (event: MessageEvent<ShuffleRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'SHUFFLE_FONTS') return;

  try {
    const slots = msg.slots ?? 4;
    const regularSlots: ArrayBuffer[] = [];
    const boldSlots: ArrayBuffer[] = [];
    const transferables: Transferable[] = [];

    for (let i = 0; i < slots; i++) {
      const reg = shuffleFontCmap(msg.regularBuffer);
      const bld = shuffleFontCmap(msg.boldBuffer);
      regularSlots.push(reg);
      boldSlots.push(bld);
      transferables.push(reg, bld);
    }

    self.postMessage(
      {
        type: 'FONTS_SHUFFLED',
        requestId: msg.requestId,
        regularSlots,
        boldSlots,
      },
      { transfer: transferables },
    );
  } catch (err) {
    self.postMessage({
      type: 'SHUFFLE_ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Font shuffling failed',
    });
  }
};
