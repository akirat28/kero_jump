import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

if (process.env.NODE_ENV === 'development') {
  initOpenNextCloudflareForDev();
}

export default {
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/index.html', destination: '/', permanent: true }];
  },
};
