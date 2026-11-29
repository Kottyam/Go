import next from "eslint-config-next";

const configs = Array.isArray(next) ? next : [next];
const eslintConfig = [
  { ignores: [".next/**", ".vercel/**", "node_modules/**", "public/sw.js"] },
  ...configs,
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/exhaustive-deps": "off",
    },
  },
];
export default eslintConfig;
