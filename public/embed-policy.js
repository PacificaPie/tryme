// The app runs on both domains. Treat both families as first-party regardless
// of the entry point, with one reviewed, separately hosted game origin.
const appHosts = ['trymecard.cn', 'trymecard.com'];
const within = (host, parent) => host === parent || host.endsWith('.' + parent);

export function frameableAddress(value, siteOrigin) {
  try {
    const target = new URL(value);
    const own = new URL(siteOrigin).hostname.replace(/\.$/, '');
    const host = target.hostname;
    if (target.protocol !== 'https:' || target.port || target.username || target.password ||
        !host || host.endsWith('.') || !own || within(own, host)) return '';
    if (host === 'qmj.trymecard.cn') return target.href;
    if (within(host, own) || appHosts.some(parent => within(host, parent))) return '';
    return target.href;
  } catch {
    return '';
  }
}
