// The one Node API vite.config.ts uses, so it type-checks without installing @types/node.
declare module "node:child_process" {
  export function execSync(command: string, options: { encoding: "utf-8" }): string;
}
