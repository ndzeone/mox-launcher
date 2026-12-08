export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MIN_AVATAR_DIM = 16;
export const MAX_AVATAR_DIM = 4096;

export interface ValidatedAvatar {
  ext: 'png' | 'jpg' | 'webp';
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
}

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  // IHDR chunk
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    // SOF0..SOF3 markers carry dimensions
    if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3
    ) {
      if (offset + 9 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const length = buf.readUInt16BE(offset + 2);
    if (length < 2) return null;
    offset += 2 + length;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return null;
  }
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8L') {
    const b0 = buf[21];
    const b1 = buf[22];
    const b2 = buf[23];
    const b3 = buf[24];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  return null;
}

export function validateAvatarBuffer(
  buffer: Buffer,
  declaredMime?: string
): { ok: true; data: ValidatedAvatar } | { ok: false; error: string } {
  if (buffer.length === 0) {
    return { ok: false, error: 'Файл изображения пустой.' };
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      error: 'Размер аватара превышает допустимый лимит 2 МБ.',
    };
  }
  if (declaredMime && !ALLOWED_MIMES.has(declaredMime)) {
    return {
      ok: false,
      error: 'Поддерживаются только форматы PNG, JPEG и WebP.',
    };
  }

  let detected: ValidatedAvatar | null = null;
  const png = parsePngDimensions(buffer);
  if (png) {
    detected = { ext: 'png', mime: 'image/png', ...png };
  } else {
    const jpeg = parseJpegDimensions(buffer);
    if (jpeg) {
      detected = { ext: 'jpg', mime: 'image/jpeg', ...jpeg };
    } else {
      const webp = parseWebpDimensions(buffer);
      if (webp) {
        detected = { ext: 'webp', mime: 'image/webp', ...webp };
      }
    }
  }

  if (!detected) {
    return {
      ok: false,
      error: 'Содержимое файла не является корректным изображением PNG, JPEG или WebP.',
    };
  }

  if (declaredMime && declaredMime !== detected.mime) {
    return {
      ok: false,
      error: 'MIME-тип файла не совпадает с фактическим содержимым изображения.',
    };
  }

  if (
    detected.width < MIN_AVATAR_DIM ||
    detected.height < MIN_AVATAR_DIM ||
    detected.width > MAX_AVATAR_DIM ||
    detected.height > MAX_AVATAR_DIM
  ) {
    return {
      ok: false,
      error: `Разрешение изображения должно быть от ${MIN_AVATAR_DIM}x${MIN_AVATAR_DIM} до ${MAX_AVATAR_DIM}x${MAX_AVATAR_DIM} пикселей.`,
    };
  }

  return { ok: true, data: detected };
}
