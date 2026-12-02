/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker image only (see /Dockerfile); Vercel builds without it.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" } : {}),
  // Installed plugin builds still link to {license_server}/pricing — keep that working.
  async redirects() {
    return [{ source: "/pricing", destination: "/certificate-generator/pricing", permanent: true }];
  },
};

module.exports = nextConfig;
