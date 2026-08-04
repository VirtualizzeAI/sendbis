import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["exceljs"],
  experimental: {
    serverActions: {
      // Planilhas de contatos podem passar bem de 1MB (limite padrão).
      bodySizeLimit: "25mb",
    },
  },
};

export default nextConfig;
