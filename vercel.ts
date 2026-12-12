const target = process.env.API_PROXY_TARGET;
if (!target) {
  throw new Error('Set API_PROXY_TARGET to the HTTPS origin of the Render API.');
}
const backend = new URL(target);
if (backend.protocol !== 'https:' || backend.href !== backend.origin + '/') {
  throw new Error('API_PROXY_TARGET must be an HTTPS origin without a path.');
}

export const config = {
  framework: 'vite',
  installCommand: 'npm ci --include=dev --workspace frontend --include-workspace-root',
  buildCommand: 'npm run build --workspace frontend',
  outputDirectory: 'frontend/dist',
  rewrites: [
    { source: '/api/:path*', destination: `${backend.origin}/api/:path*` },
    { source: '/uploads/:path*', destination: `${backend.origin}/uploads/:path*` },
    { source: '/(.*)', destination: '/index.html' },
  ],
};
