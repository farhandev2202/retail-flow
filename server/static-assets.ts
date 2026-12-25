export function hasEmbeddedDist(): boolean {
  return readEmbeddedAsset('index.html') !== null;
}

export function readEmbeddedRawAsset(key: string): Buffer | null {
  try {
    const sea = process.getBuiltinModule?.('node:sea') as {
      isSea?: () => boolean;
      getRawAsset?: (key: string) => ArrayBuffer;
    } | undefined;
    if (!sea?.isSea?.() || !sea.getRawAsset) return null;
    return Buffer.from(sea.getRawAsset(key));
  } catch {
    return null;
  }
}

export function readEmbeddedAsset(relPath: string): Buffer | null {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '') || 'index.html';
  return readEmbeddedRawAsset(`dist/${normalized}`);
}
