/**
 * Offline client-side image compression using HTMLCanvasElement.
 * Resizes uploaded device photos to <= 1280px max dimension and outputs
 * clean JPEG/PNG data URLs safe for IndexedDB storage, DOCX, and PDF export.
 */

const MAX_DIMENSION = 1280;

export async function compressDeviceImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, GIF, or WebP).');
  }

  // Keep small PNG/GIF files directly if under 120 KB
  if ((file.type === 'image/png' || file.type === 'image/gif') && file.size <= 120 * 1024) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read the selected image.'));
      reader.readAsDataURL(file);
    });
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not load the selected image.'));
      el.src = objectUrl;
    });

    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (targetW > MAX_DIMENSION || targetH > MAX_DIMENSION) {
      const ratio = Math.min(MAX_DIMENSION / targetW, MAX_DIMENSION / targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not available in this browser.');
    }

    // Fill subtle white backdrop in case of transparent JPEG conversion
    if (file.type !== 'image/png') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', 0.86);
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= 450_000) {
      return pngUrl;
    }
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
