import coreWebVitals from "eslint-config-next/core-web-vitals";

const config = [
  ...coreWebVitals,
  {
    ignores: [".next/**", "node_modules/**", "drizzle/**", "next-env.d.ts", ".claude/**"],
  },
];

export default config;
