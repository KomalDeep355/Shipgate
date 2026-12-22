export const isForge =
  typeof window !== 'undefined' &&
  window.parent !== window &&
  document.referrer.includes('atlassian.net');

export async function invokeBridge(name, payload) {
  const { invoke } = await import('@forge/bridge');
  return invoke(name, payload);
}

export async function openInJira(path) {
  if (!isForge) return;
  const { router } = await import('@forge/bridge');
  return router.open(path);
}
