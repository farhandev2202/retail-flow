export function isPrivatePath(pathname: string): boolean {
  const lower = pathname.replace(/\\/g, '/').toLowerCase();
  if (/(?:^|\/)(?:\.local-data|data|release|\.git|\.env(?:\.[^/]*)?|server|config\.json|warehouse\.key)(?:\/|$)/.test(lower)) return true;
  if (/\.sqlite(?:3)?(?:[-.][^/]*)?(?:\/|$)/.test(lower)) return true;
  return false;
}
