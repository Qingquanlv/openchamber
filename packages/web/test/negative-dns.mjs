import dns from 'node:dns';

// Preload only in the fixture processes. Some local resolvers return a proxy
// address for reserved names, so a lookup that should fail can reach the network.
const lookup = dns.lookup;
const missing = new Set(['blocked.test', 'one.example.test', 'proxied.invalid']);

dns.lookup = (host, ...args) => {
  if (!missing.has(host)) return lookup(host, ...args);
  const error = Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND', hostname: host });
  process.nextTick(args.at(-1), error);
};
