export async function compressImageFileToDataUrl(
  file: File,
  options: { maxDimension?: number; maxBytes?: number } = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 640;
  const maxBytes = options.maxBytes ?? 280000;

  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WEBP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl) {
    throw new Error('File gambar tidak terbaca.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Format gambar tidak didukung browser.'));
    image.src = rawDataUrl;
  });

  let dim = maxDimension;
  let quality = 0.84;

  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, dim / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed.length <= maxBytes) {
      return compressed;
    }

    quality = Math.max(0.45, quality - 0.1);
    dim = Math.max(240, Math.round(dim * 0.8));
  }

  throw new Error('Ukuran gambar terlalu besar setelah kompresi. Gunakan gambar dengan resolusi lebih kecil.');
}
