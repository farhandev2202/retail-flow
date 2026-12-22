export function hasEmbeddedDist(): boolean {
  return readEmbeddedAsset('index.html') !== null;
}

export function readEmbeddedAsset(relPath: string): Buffer | null {
  try {
    const sea = process.getBuiltinModule?.('node:sea') as {
      isSea?: () => boolean;
      getRawAsset?: (key: string) => ArrayBuffer;
    } | undefined;
    if (!sea?.isSea?.() || !sea.getRawAsset) return null;
    const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '') || 'index.html';
    const raw = sea.getRawAsset(`dist/${normalized}`);
    return Buffer.from(raw);
  } catch {
    return null;
  }
}
